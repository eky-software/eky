package fi.eky.workreports.application

import fi.eky.workreports.domain.DraftFreezeResult
import fi.eky.workreports.domain.freezeWorkReport
import java.util.UUID
import java.util.concurrent.Semaphore

internal enum class DraftDeliveryState(val storedValue: String) {
    QUEUED("queued"),
    RETRY_WAIT("retry_wait"),
    ACTION_REQUIRED("action_required"),
    RECEIVED("received");

    val isSendable: Boolean get() = this == QUEUED || this == RETRY_WAIT

    companion object {
        fun fromStored(value: String): DraftDeliveryState = entries.single { it.storedValue == value }
    }
}

internal enum class DeliveryFailure {
    AUTHENTICATION, AUTHORIZATION, APP_CHECK, CONTEXT_MISMATCH, INVALID_REPORT, CONFLICT, UNEXPECTED_RESPONSE,
    ACCOUNT_UNAVAILABLE,
}

internal sealed interface DeliveryAttemptResult {
    data class Accepted(val cloudReceivedAt: String) : DeliveryAttemptResult
    data class Retry(val retryAfterSeconds: Long? = null) : DeliveryAttemptResult
    data class ActionRequired(val reason: DeliveryFailure) : DeliveryAttemptResult
}

internal fun interface WorkReportTransport {
    fun send(binding: VerifiedDraftBinding, reportId: UUID, body: ByteArray): DeliveryAttemptResult
}

internal interface DeliverySessionGuard {
    fun <T> whenCurrent(action: () -> T): T?
}

internal data class OutboxReport(
    val queueId: UUID,
    val reportId: UUID,
    val body: ByteArray,
    val state: DraftDeliveryState,
    val stateVersion: Long,
    val attempts: Int,
    val cloudReceivedAt: String?,
    val failure: DeliveryFailure?,
)

internal sealed interface SubmitDraftResult {
    data class Locked(
        val queueId: UUID,
        val reportId: UUID,
        val state: DraftDeliveryState,
        val failure: DeliveryFailure? = null,
    ) : SubmitDraftResult
    data object Conflict : SubmitDraftResult
    data object Invalid : SubmitDraftResult
    data object TooLarge : SubmitDraftResult
}

internal interface WorkReportQueueStore {
    fun read(binding: VerifiedDraftBinding, reportId: UUID): OutboxReport?
    /** Freeze only the current revision, inside the transaction that enqueues it. */
    fun enqueue(
        binding: VerifiedDraftBinding,
        draft: StoredDraft,
        freeze: () -> DraftFreezeResult,
    ): SubmitDraftResult
    fun claim(binding: VerifiedDraftBinding, reportId: UUID): OutboxReport?
    fun finish(
        binding: VerifiedDraftBinding,
        claim: OutboxReport,
        result: DeliveryAttemptResult,
    )
}

internal class WorkReportOutbox(
    private val binding: VerifiedDraftBinding,
    private val store: WorkReportQueueStore,
    private val onQueued: (UUID) -> Unit = {},
) {
    fun queue(draft: StoredDraft): SubmitDraftResult {
        val result = store.enqueue(binding, draft) { freezeWorkReport(draft.reportId, draft.content) }
        if (result is SubmitDraftResult.Locked && result.state.isSendable) onQueued(result.queueId)
        return result
    }

    fun deliver(reportId: UUID, transport: WorkReportTransport): OutboxReport? =
        deliver(reportId, null, transport)

    fun deliver(
        reportId: UUID,
        guard: DeliverySessionGuard?,
        transport: WorkReportTransport,
    ): OutboxReport? = deliverUsing(reportId, guard) { claim ->
        transport.send(binding, claim.reportId, claim.body)
    }

    suspend fun deliverForeground(
        reportId: UUID,
        guard: DeliverySessionGuard,
        send: suspend (OutboxReport) -> DeliveryAttemptResult,
    ): OutboxReport? = deliverUsing(reportId, guard) { claim -> send(claim) }

    private inline fun deliverUsing(
        reportId: UUID,
        guard: DeliverySessionGuard?,
        send: (OutboxReport) -> DeliveryAttemptResult,
    ): OutboxReport? {
        if (!activePost.tryAcquire()) return whenCurrent(guard) { store.read(binding, reportId) }
        try {
            val claim = whenCurrent(guard) { store.claim(binding, reportId) }
                ?: return whenCurrent(guard) { store.read(binding, reportId) }
            if (whenCurrent(guard) { true } != true) return null
            val result = send(claim)
            return whenCurrent(guard) {
                store.finish(binding, claim, result)
                store.read(binding, reportId)
            }
        } finally {
            activePost.release()
        }
    }

    private fun <T> whenCurrent(guard: DeliverySessionGuard?, action: () -> T): T? =
        if (guard == null) action() else guard.whenCurrent(action)

    private companion object {
        val activePost = Semaphore(1)
    }
}
