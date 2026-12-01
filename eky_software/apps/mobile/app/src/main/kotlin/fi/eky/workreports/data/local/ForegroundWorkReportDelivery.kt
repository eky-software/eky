package fi.eky.workreports.data.local

import fi.eky.workreports.application.DeliveryAttemptResult
import fi.eky.workreports.application.DeliverySessionGuard
import fi.eky.workreports.application.VerifiedDeliverySession
import fi.eky.workreports.application.WorkReportOutbox
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.delay

internal class ForegroundWorkReportDelivery(
    private val session: VerifiedDeliverySession,
    private val queue: RoomWorkReportQueue,
    private val send: suspend (UUID, ByteArray, suspend () -> Boolean) -> DeliveryAttemptResult,
) {
    private val authenticationConfirmed = AtomicBoolean()

    fun confirmAuthentication() {
        authenticationConfirmed.set(true)
    }

    suspend fun deliverPending(shouldContinue: () -> Boolean = { true }) {
        if (!session.canSubmit) return
        val context = currentCoroutineContext()
        val guard = object : DeliverySessionGuard {
            override fun <T> whenCurrent(action: () -> T): T? = session.whenCurrent {
                if (context[Job]?.isActive == false) null else action()
            }
        }
        val binding = session.binding
        val outbox = WorkReportOutbox(binding, queue)
        val reportIds = guard.whenCurrent {
            if (authenticationConfirmed.getAndSet(false)) {
                try {
                    queue.releaseAuthenticationBlocks(binding)
                } catch (error: RuntimeException) {
                    authenticationConfirmed.set(true)
                    throw error
                }
            }
            queue.pendingQueueIds(binding).mapNotNull { queue.reportIdForQueue(binding, it) }
        }.orEmpty()
        for (reportId in reportIds) {
            context.ensureActive()
            if (!session.isCurrent() || !shouldContinue()) return
            outbox.deliverForeground(reportId, guard) { claim ->
                var repeated = false
                suspend fun reservePost(): Boolean {
                    while (true) {
                        context.ensureActive()
                        val wait = guard.whenCurrent { queue.reserveForegroundPost(binding, claim, repeated) }
                            ?: return false
                        if (wait == 0L) {
                            repeated = true
                            return true
                        }
                        delay(wait)
                    }
                }
                send(claim.reportId, claim.body, ::reservePost)
            }
        }
    }
}
