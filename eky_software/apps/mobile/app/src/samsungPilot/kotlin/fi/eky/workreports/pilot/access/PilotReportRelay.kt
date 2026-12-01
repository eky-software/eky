package fi.eky.workreports.pilot.access

import android.os.SystemClock
import fi.eky.workreports.application.DeliveryAttemptResult
import fi.eky.workreports.application.DeliveryFailure
import fi.eky.workreports.application.VerifiedDeliverySession
import fi.eky.workreports.data.remote.RelayWorkReportTransport
import fi.eky.workreports.data.remote.RelayPostResult
import fi.eky.workreports.data.remote.RelayProofRefresh
import fi.eky.workreports.pilot.auth.PilotFirebaseConfig
import fi.eky.workreports.pilot.auth.PilotIdentity
import fi.eky.workreports.pilot.auth.PilotRequestProof
import java.net.URL
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull

internal enum class PilotAccessLoss { BINDING, SUBMISSION }

internal class PilotReportRelay(
    private val config: PilotFirebaseConfig,
    private val identity: PilotIdentity,
    private val openConnection: (URL) -> HttpsURLConnection,
    private val workBudgetMillis: Long = WORK_BUDGET_MILLIS,
) {
    init {
        require(workBudgetMillis in 1..WORK_BUDGET_MILLIS)
    }

    private val accessClient = ReportAccessClient(config::acceptsCompany, openConnection)
    private val accessLock = Mutex()
    private var nextAccessAt = 0L

    suspend fun requestAccess(): ReportAccessResult {
        if (!identity.hasSession) return ReportAccessResult.SessionChanged
        val proof = requestProof(PROOF_BUDGET_MILLIS, RelayProofRefresh.ID_TOKEN)
            ?: return ReportAccessResult.Unavailable
        return checkAccess(proof)
    }

    suspend fun submitReport(
        session: VerifiedDeliverySession,
        reportId: UUID,
        body: ByteArray,
        reservePost: suspend () -> Boolean,
        onAccessLost: (PilotAccessLoss) -> Unit = {},
    ): DeliveryAttemptResult {
        val deadline = SystemClock.elapsedRealtime() + workBudgetMillis
        fun timeLeft() = (deadline - SystemClock.elapsedRealtime()).coerceAtLeast(0)
        return withTimeoutOrNull(workBudgetMillis) {
            val first = submitOnce(session, reportId, body, reservePost, onAccessLost, ::timeLeft)
            val result = first.proofRefresh?.let { refresh ->
                submitOnce(session, reportId, body, reservePost, onAccessLost, ::timeLeft, refresh)
            } ?: first
            if (result.bindingDenied) onAccessLost(PilotAccessLoss.BINDING)
            result.delivery
        }?.takeIf { timeLeft() > 0 } ?: DeliveryAttemptResult.Retry()
    }

    private suspend fun submitOnce(
        session: VerifiedDeliverySession,
        reportId: UUID,
        body: ByteArray,
        reservePost: suspend () -> Boolean,
        onAccessLost: (PilotAccessLoss) -> Unit,
        timeLeft: () -> Long,
        refresh: RelayProofRefresh? = null,
    ): RelayPostResult {
        val changed = RelayPostResult(DeliveryAttemptResult.ActionRequired(DeliveryFailure.CONTEXT_MISMATCH))
        val retry = RelayPostResult(DeliveryAttemptResult.Retry())
        if (!session.isCurrent()) return changed
        val proof = requestProof(timeLeft().coerceAtMost(PROOF_BUDGET_MILLIS), refresh) ?: return retry
        if (proof.uid != session.binding.uid || !session.isCurrent()) return changed

        val access = checkAccess(proof, timeLeft, session::isCurrent)
        when (access) {
            is ReportAccessResult.Verified -> {
                if (access.access.binding != session.binding) {
                    return changed.copy(bindingDenied = true)
                }
                if (!access.access.canSubmit) {
                    onAccessLost(PilotAccessLoss.SUBMISSION)
                    return RelayPostResult(DeliveryAttemptResult.ActionRequired(DeliveryFailure.AUTHORIZATION))
                }
            }
            ReportAccessResult.Denied -> return RelayPostResult(
                DeliveryAttemptResult.ActionRequired(DeliveryFailure.AUTHORIZATION),
                bindingDenied = true,
            )
            ReportAccessResult.SessionChanged -> return changed
            ReportAccessResult.Unavailable -> return retry
        }

        val attempt = currentCoroutineContext()
        val current = { attempt.isActive && timeLeft() > 0 && proof.isCurrent() && session.isCurrent() }
        if (!current() || !reservePost() || !current()) return retry
        return runInterruptible(Dispatchers.IO) {
            RelayWorkReportTransport(
                expectedBinding = session.binding,
                endpoint = URL(SUBMIT_ENDPOINT),
                openConnection = openConnection,
                canStartRequest = current,
                token = proof.idToken,
                appProof = proof.appCheck,
                timeoutMillis = timeLeft(),
            ).sendWithChallenge(session.binding, reportId, body)
        }
    }

    private suspend fun requestProof(budgetMillis: Long, refresh: RelayProofRefresh?): PilotRequestProof? =
        withTimeoutOrNull(budgetMillis) {
            identity.requestProof(
                refreshIdToken = refresh == RelayProofRefresh.ID_TOKEN,
                refreshAppCheck = refresh == RelayProofRefresh.APP_CHECK,
            )
        }

    private suspend fun checkAccess(
        proof: PilotRequestProof,
        timeLeft: () -> Long = { WORK_BUDGET_MILLIS },
        sessionIsCurrent: () -> Boolean = { true },
    ): ReportAccessResult = accessLock.withLock {
        val attempt = currentCoroutineContext()
        val current = { attempt.isActive && timeLeft() > 0 && proof.isCurrent() && sessionIsCurrent() }
        val wait = nextAccessAt - SystemClock.elapsedRealtime()
        if (wait > 0) delay(wait)
        if (!current()) return@withLock ReportAccessResult.SessionChanged
        nextAccessAt = SystemClock.elapsedRealtime() + ACCESS_INTERVAL_MILLIS
        val result = runInterruptible(Dispatchers.IO) {
            accessClient.check(config.projectId, proof.uid, proof.idToken, proof.appCheck, timeLeft(), current)
        }
        if (current()) result else ReportAccessResult.SessionChanged
    }

    private companion object {
        const val WORK_BUDGET_MILLIS = 60_000L
        const val PROOF_BUDGET_MILLIS = 10_000L
        const val ACCESS_INTERVAL_MILLIS = 1_250L
        const val SUBMIT_ENDPOINT =
            "https://europe-north1-eky-projekti.cloudfunctions.net/workerReportSubmit" + RelayWorkReportTransport.SUBMIT_PATH
    }
}
