package fi.eky.workreports.data.local

import fi.eky.workreports.application.DeliveryAttemptResult
import fi.eky.workreports.application.DeliveryFailure
import fi.eky.workreports.application.DraftDeliveryState
import fi.eky.workreports.application.OutboxReport
import fi.eky.workreports.application.SubmitDraftResult
import fi.eky.workreports.application.StoredDraft
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportQueueStore
import fi.eky.workreports.domain.DraftFreezeResult
import java.util.UUID
import java.util.concurrent.Callable

internal class RoomWorkReportQueue(
    private val database: DraftDatabase,
    private val clock: OutboxClock,
) : WorkReportQueueStore {
    private val outbox = database.outbox()
    private val drafts = database.drafts()

    override fun read(binding: VerifiedDraftBinding, reportId: UUID): OutboxReport? =
        database.runInTransaction(Callable { find(binding, reportId)?.toReport() })

    fun pendingQueueIds(binding: VerifiedDraftBinding): List<UUID> = with(binding) {
        outbox.pendingQueueIds(environmentId, firebaseProjectId, uid, cloudCompanyId, SENDABLE_STATES)
            .map(UUID::fromString)
    }

    fun reportIdForQueue(binding: VerifiedDraftBinding, queueId: UUID): UUID? = with(binding) {
        outbox.reportIdForQueue(environmentId, firebaseProjectId, uid, cloudCompanyId, queueId.toString())
            ?.let(UUID::fromString)
    }

    fun hasIdentityBlock(binding: VerifiedDraftBinding): Boolean = with(binding) {
        outbox.hasIdentityBlock(
            environmentId, firebaseProjectId, uid, cloudCompanyId,
            DraftDeliveryState.ACTION_REQUIRED.storedValue, IDENTITY_FAILURES,
        )
    }

    fun releaseAuthenticationBlocks(binding: VerifiedDraftBinding) = with(binding) {
        outbox.releaseAuthenticationBlocks(
            environmentId, firebaseProjectId, uid, cloudCompanyId,
            DraftDeliveryState.ACTION_REQUIRED.storedValue, DeliveryFailure.AUTHENTICATION.name,
            DraftDeliveryState.QUEUED.storedValue,
        )
    }

    override fun enqueue(
        binding: VerifiedDraftBinding,
        draft: StoredDraft,
        freeze: () -> DraftFreezeResult,
    ): SubmitDraftResult = database.runInTransaction(Callable {
        val owner = findDraft(binding, draft.reportId) ?: return@Callable SubmitDraftResult.Conflict
        if (owner.revision != draft.revision) return@Callable SubmitDraftResult.Conflict
        outbox.find(owner.reportId)?.let { return@Callable it.toLocked() }

        val body = when (val frozen = freeze()) {
            DraftFreezeResult.Invalid -> return@Callable SubmitDraftResult.Invalid
            DraftFreezeResult.TooLarge -> return@Callable SubmitDraftResult.TooLarge
            is DraftFreezeResult.Ready -> frozen.body
        }

        // The unique outbox row also locks the draft against edits.
        val row = OutboxRow(
            queueId = UUID.randomUUID().toString(),
            reportId = owner.reportId,
            body = body,
            state = DraftDeliveryState.QUEUED.storedValue,
            stateVersion = 0,
            attempts = 0,
        )
        outbox.insert(row)
        row.toLocked()
    })

    override fun claim(binding: VerifiedDraftBinding, reportId: UUID): OutboxReport? =
        database.runInTransaction(Callable {
            val owner = findDraft(binding, reportId) ?: return@Callable null
            if (hasIdentityBlock(binding)) return@Callable null
            val now = advanceClock()
            val row = outbox.find(owner.reportId) ?: return@Callable null
            if (!DraftDeliveryState.fromStored(row.state).isSendable) return@Callable null
            if (row.nextAttemptAt?.let { now < it } == true) return@Callable null
            val companyWait = outbox.companyWaitUntil(binding.environmentId, binding.firebaseProjectId, binding.cloudCompanyId)
            if (companyWait?.let { now < it } == true) return@Callable null
            if (outbox.lastPostStartedAt()?.let { now < it + MIN_POST_INTERVAL_MILLIS } == true) return@Callable null

            // A killed process leaves a recoverable retry time, not a persistent sending lock.
            val claimed = row.copy(
                state = DraftDeliveryState.RETRY_WAIT.storedValue,
                stateVersion = row.stateVersion + 1,
                attempts = row.attempts + 1,
                lastAttemptAt = now,
                nextAttemptAt = now + INITIAL_RETRY_MILLIS,
            )
            outbox.update(claimed)
            claimed.toReport()
        })

    /** Returns the wait before a POST, zero when reserved, or null when the claim is no longer current. */
    fun reserveForegroundPost(binding: VerifiedDraftBinding, claim: OutboxReport, repeated: Boolean): Long? =
        database.runInTransaction(Callable {
            val row = find(binding, claim.reportId) ?: return@Callable null
            if (row.queueId != claim.queueId.toString() || row.stateVersion != claim.stateVersion ||
                row.state != DraftDeliveryState.RETRY_WAIT.storedValue || hasIdentityBlock(binding)
            ) return@Callable null
            val now = advanceClock()
            val companyWait = outbox.companyWaitUntil(binding.environmentId, binding.firebaseProjectId, binding.cloudCompanyId)
                ?: now
            val lastPost = outbox.lastPostStartedAt()
            // Claim reserved the first slot. A second HTTP POST must reserve a new slot.
            val applicationWait = if (lastPost != null && (repeated || lastPost != row.lastAttemptAt)) {
                lastPost + MIN_POST_INTERVAL_MILLIS
            } else now
            val wait = maxOf(companyWait, applicationWait) - now
            if (wait > 0) return@Callable wait

            outbox.update(row.copy(lastAttemptAt = now, nextAttemptAt = now + INITIAL_RETRY_MILLIS))
            0L
        })

    override fun finish(
        binding: VerifiedDraftBinding,
        claim: OutboxReport,
        result: DeliveryAttemptResult,
    ) {
        database.runInTransaction {
            val row = find(binding, claim.reportId) ?: return@runInTransaction
            if (row.queueId != claim.queueId.toString() || row.stateVersion != claim.stateVersion ||
                row.state != DraftDeliveryState.RETRY_WAIT.storedValue
            ) return@runInTransaction

            val finished = when (result) {
                is DeliveryAttemptResult.Accepted -> row.copy(
                    state = DraftDeliveryState.RECEIVED.storedValue,
                    nextAttemptAt = null,
                    cloudReceivedAt = result.cloudReceivedAt,
                    failure = null,
                )

                is DeliveryAttemptResult.Retry -> {
                    val now = advanceClock()
                    val delay = INITIAL_RETRY_MILLIS shl (row.attempts - 1).coerceIn(0, 10)
                    val requestedWait = result.retryAfterSeconds?.takeIf { it in 1L..MAX_RETRY_AFTER_SECONDS }
                        ?.let { now + it * 1_000 }
                    row.copy(
                        nextAttemptAt = maxOf(now + minOf(delay, MAX_RETRY_MILLIS), requestedWait ?: now),
                        companyWaitUntil = requestedWait?.let { maxOf(it, row.companyWaitUntil ?: it) }
                            ?: row.companyWaitUntil,
                    )
                }

                is DeliveryAttemptResult.ActionRequired -> row.copy(
                    state = DraftDeliveryState.ACTION_REQUIRED.storedValue,
                    nextAttemptAt = null,
                    failure = result.reason.name,
                )
            }
            outbox.update(finished.copy(stateVersion = row.stateVersion + 1))
        }
    }

    // Queue deadlines share this persisted timeline. Credit only elapsed time observed in a single boot.
    private fun advanceClock(): Long {
        val reading = clock.read()
        val previous = outbox.clock()
        val queueMillis = when {
            previous == null -> {
                // Schema 2 stored wall-clock deadlines. Restart those waits at their upper bounds.
                outbox.rebaseLegacyDeadlines(MAX_RETRY_MILLIS, MAX_RETRY_AFTER_SECONDS * 1_000)
                0L
            }

            previous.epoch != reading.epoch -> previous.queueMillis
            reading.elapsedMillis <= previous.elapsedMillis -> return previous.queueMillis
            else -> previous.queueMillis + (reading.elapsedMillis - previous.elapsedMillis)
        }
        outbox.saveClock(OutboxClockRow(epoch = reading.epoch, elapsedMillis = reading.elapsedMillis, queueMillis = queueMillis))
        return queueMillis
    }

    private fun find(binding: VerifiedDraftBinding, reportId: UUID): OutboxRow? =
        findDraft(binding, reportId)?.let { outbox.find(it.reportId) }

    private fun findDraft(binding: VerifiedDraftBinding, reportId: UUID): DraftRow? =
        with(binding) {
            drafts.find(reportId.toString(), environmentId, firebaseProjectId, uid, cloudCompanyId)
        }

    private fun OutboxRow.toLocked(): SubmitDraftResult.Locked {
        val deliveryState = DraftDeliveryState.fromStored(state)
        return SubmitDraftResult.Locked(
            UUID.fromString(queueId), UUID.fromString(reportId), deliveryState,
            deliveryFailureFromStored(deliveryState, failure),
        )
    }

    private fun OutboxRow.toReport(): OutboxReport {
        val deliveryState = DraftDeliveryState.fromStored(state)
        return OutboxReport(
            UUID.fromString(queueId), UUID.fromString(reportId), body,
            deliveryState, stateVersion, attempts, cloudReceivedAt,
            deliveryFailureFromStored(deliveryState, failure),
        )
    }

    private companion object {
        val SENDABLE_STATES = DraftDeliveryState.entries.filter(DraftDeliveryState::isSendable)
            .map(DraftDeliveryState::storedValue)
        val IDENTITY_FAILURES = listOf(DeliveryFailure.AUTHENTICATION.name, DeliveryFailure.ACCOUNT_UNAVAILABLE.name)
        const val MIN_POST_INTERVAL_MILLIS = 7_000L
        const val INITIAL_RETRY_MILLIS = 30_000L
        const val MAX_RETRY_MILLIS = 18_000_000L
        const val MAX_RETRY_AFTER_SECONDS = 86_400L
    }
}

internal fun deliveryFailureFromStored(state: DraftDeliveryState?, reason: String?): DeliveryFailure? {
    if (state != DraftDeliveryState.ACTION_REQUIRED) return null
    return DeliveryFailure.entries.firstOrNull { it.name == reason } ?: DeliveryFailure.UNEXPECTED_RESPONSE
}
