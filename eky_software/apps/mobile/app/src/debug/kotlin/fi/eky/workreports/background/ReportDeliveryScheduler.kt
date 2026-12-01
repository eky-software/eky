package fi.eky.workreports.background

import android.content.Context
import android.os.SystemClock
import android.util.Log
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import fi.eky.workreports.ExperimentDatabase
import fi.eky.workreports.application.DeliverySessionGuard
import fi.eky.workreports.application.DraftDeliveryState
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportOutbox
import fi.eky.workreports.data.local.OutboxClock
import fi.eky.workreports.data.local.RoomWorkReportQueue
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

private const val QUEUE_ID_INPUT = "queueId"
private const val LOG_TAG = "EkyWorkReports"
private const val WORK_BUDGET_MILLIS = 60_000L

private fun roomQueue(context: Context) =
    RoomWorkReportQueue(ExperimentDatabase.get(context), OutboxClock.android(context))

internal class ReportDeliveryScheduler(context: Context) {
    private val app = context.applicationContext

    fun schedule(queueId: UUID) = schedule(queueId, ExistingWorkPolicy.KEEP)

    fun reconcile(binding: VerifiedDraftBinding, replace: Boolean = false) {
        val session = EmulatorDeliverySessions.current(app) ?: return
        if (session.binding != binding) return
        try {
            val queueIds = session.guard.whenCurrent {
                val queue = roomQueue(app)
                if (replace) queue.releaseAuthenticationBlocks(binding)
                if (queue.hasIdentityBlock(binding)) emptyList() else queue.pendingQueueIds(binding)
            }.orEmpty()
            val policy = if (replace) ExistingWorkPolicy.REPLACE else ExistingWorkPolicy.KEEP
            queueIds.forEach { schedule(it, policy) }
        } catch (_: RuntimeException) {
            Log.w(LOG_TAG, "report_schedule_reconciliation_failed")
        }
    }

    private fun schedule(queueId: UUID, policy: ExistingWorkPolicy) {
        try {
            val request = OneTimeWorkRequestBuilder<ReportDeliveryWorker>()
                .setInputData(workDataOf(QUEUE_ID_INPUT to queueId.toString()))
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(app).enqueueUniqueWork(workName(queueId), policy, request)
        } catch (_: RuntimeException) {
            // Room already owns the queued report; opening the app reconciles it again.
            Log.w(LOG_TAG, "report_schedule_failed")
        }
    }

    companion object {
        fun workName(queueId: UUID): String = "wr02-report-$queueId"
    }
}

class ReportDeliveryWorker(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result = try {
        withTimeoutOrNull(WORK_BUDGET_MILLIS) {
            val job = checkNotNull(currentCoroutineContext()[Job])
            val deadline = SystemClock.elapsedRealtime() + WORK_BUDGET_MILLIS
            withContext(Dispatchers.IO) { deliver(job, deadline) }
        } ?: Result.retry()
    } catch (error: CancellationException) {
        throw error
    } catch (_: Exception) {
        Log.w(LOG_TAG, "report_background_attempt_failed")
        Result.retry()
    }

    private fun deliver(job: Job, deadline: Long): Result {
        val rawId = inputData.getString(QUEUE_ID_INPUT) ?: return Result.failure()
        if (inputData.keyValueMap.keys != setOf(QUEUE_ID_INPUT)) return Result.failure()
        val queueId = try {
            UUID.fromString(rawId)
        } catch (_: IllegalArgumentException) {
            return Result.failure()
        }
        if (queueId.version() != 4 || queueId.toString() != rawId) return Result.failure()

        val session = EmulatorDeliverySessions.current(applicationContext) ?: return Result.success()
        val queue = roomQueue(applicationContext)
        val guard = object : DeliverySessionGuard {
            override fun <T> whenCurrent(action: () -> T): T? = session.guard.whenCurrent {
                if (job.isActive && !isStopped && SystemClock.elapsedRealtime() < deadline) action() else null
            }
        }
        val reportId = guard.whenCurrent {
            if (queue.hasIdentityBlock(session.binding)) null else queue.reportIdForQueue(session.binding, queueId)
        } ?: return Result.success()
        val delivery = WorkReportOutbox(session.binding, queue).deliver(reportId, guard, session.transport)
        return when (delivery?.state) {
            DraftDeliveryState.QUEUED, DraftDeliveryState.RETRY_WAIT -> Result.retry()
            else -> Result.success()
        }
    }
}
