package fi.eky.workreports.pilot

import android.app.Activity
import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import fi.eky.workreports.R
import fi.eky.workreports.application.DeliverySessionGuard
import fi.eky.workreports.application.VerifiedDeliverySession
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportDrafts
import fi.eky.workreports.application.WorkReportOutbox
import fi.eky.workreports.data.local.DraftDatabase
import fi.eky.workreports.data.local.ForegroundWorkReportDelivery
import fi.eky.workreports.data.local.OutboxClock
import fi.eky.workreports.data.local.RoomDraftStore
import fi.eky.workreports.data.local.RoomWorkReportQueue
import fi.eky.workreports.ui.DraftEditorSession
import fi.eky.workreports.ui.DraftViewModel
import fi.eky.workreports.pilot.access.LocalPilotBinding
import fi.eky.workreports.pilot.access.PilotAccessLoss
import fi.eky.workreports.pilot.access.ReportAccessResult
import fi.eky.workreports.pilot.auth.GoogleAccountSelection
import fi.eky.workreports.pilot.auth.PilotIdentity
import fi.eky.workreports.pilot.access.PilotReportRelay
import fi.eky.workreports.pilot.auth.SignInResult
import fi.eky.workreports.pilot.auth.SignOutResult
import java.util.concurrent.atomic.AtomicReference
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

internal enum class PilotOperation { CHOOSE_GOOGLE_ACCOUNT, SIGN_IN, SIGN_OUT, APP_CHECK, REPORT_ACCESS }

internal class PilotViewModel(
    private val app: PilotApplication,
) : ViewModel() {
    private val config = app.pilotConfig()
    private val identity = try {
        config?.let(app::createPilotIdentity)
    } catch (_: RuntimeException) {
        null
    }
    private val relay = identity?.let {
        PilotReportRelay(checkNotNull(config), it, app::openPilotConnection)
    }
    private val localBinding = config?.let { LocalPilotBinding(app, it) }

    val setupIssue = when {
        config == null -> R.string.pilot_config_unavailable
        identity == null -> R.string.pilot_setup_failed
        else -> null
    }
    var hasSession by mutableStateOf(identity?.hasSession == true)
        private set
    var operation by mutableStateOf<PilotOperation?>(null)
        private set
    var signInMessage by mutableStateOf<Int?>(null)
        private set
    var appCheckMessage by mutableStateOf(R.string.pilot_app_check_idle)
        private set

    var reportAccessMessage by mutableStateOf(R.string.pilot_report_access_idle)
        private set
    var drafts by mutableStateOf<DraftViewModel?>(null)
        private set
    var canDeliver by mutableStateOf(false)
        private set
    var delivering by mutableStateOf(false)
        private set

    private val draftEditor = DraftEditorSession()
    private var deliverySession: VerifiedDeliverySession? = null
    private var delivery: ForegroundWorkReportDelivery? = null
    private var deliveryJob: Job? = null
    private var canQueue by mutableStateOf(false)
    private var accessLoss = AtomicReference<PilotAccessLoss?>()

    private var activeUid: String? = null
    private var observedSession = false
    private var sessionGeneration = 0L
    private val stopObservingSession = identity?.let { service ->
        service.observeSession { uid -> onSessionChanged(service, uid) }
    }

    private fun onSessionChanged(service: PilotIdentity, uid: String?) {
        val initial = !observedSession
        observedSession = true
        if (initial || activeUid != uid) {
            clearReportSession()
            activeUid = uid
            sessionGeneration++
            signInMessage = null
            reportAccessMessage = R.string.pilot_report_access_idle
            val access = if (initial && uid != null && service.isCurrent(uid)) localBinding?.load(uid) else null
            if (access == null) {
                clearLocalBinding()
            } else {
                openReportSession(service, access.binding, access.canQueue, submitVerified = false)
                reportAccessMessage = R.string.pilot_report_access_saved
            }
        }
        hasSession = uid != null
    }

    suspend fun signIn(activity: Activity) {
        val service = identity ?: return
        if (hasSession || operation != null) return
        if (!clearLocalBinding()) {
            signInMessage = R.string.pilot_draft_binding_storage_failed
            return
        }
        signInMessage = null
        operation = PilotOperation.CHOOSE_GOOGLE_ACCOUNT
        try {
            val selection = service.selectGoogleAccount(activity)
            currentCoroutineContext().ensureActive()
            when (selection) {
                is GoogleAccountSelection.Selected -> {
                    operation = PilotOperation.SIGN_IN
                    launchOperation {
                        signInMessage = service.signIn(selection.credential).message()
                    }
                }
                is GoogleAccountSelection.Unavailable -> signInMessage = selection.reason.message()
            }
        } finally {
            if (operation == PilotOperation.CHOOSE_GOOGLE_ACCOUNT) operation = null
        }
    }

    fun signOut() {
        val service = identity ?: return
        if (!hasSession || operation != null) return
        clearReportSession()
        clearLocalBinding()
        sessionGeneration++
        operation = PilotOperation.SIGN_OUT
        launchOperation {
            signInMessage = when (service.signOut()) {
                SignOutResult.SIGNED_OUT -> R.string.pilot_signed_out
                SignOutResult.CREDENTIAL_STATE_NOT_CLEARED -> R.string.pilot_credential_state_not_cleared
                SignOutResult.FAILED -> R.string.pilot_sign_out_failed
            }
        }
    }

    fun requestAppCheck() {
        val service = identity ?: return
        if (operation != null) return
        operation = PilotOperation.APP_CHECK
        launchOperation {
            appCheckMessage = if (service.requestAppCheck()) {
                R.string.pilot_app_check_ready
            } else {
                R.string.pilot_app_check_failed
            }
        }
    }

    fun requestReportAccess() {
        val service = identity ?: return
        val reportRelay = relay ?: return
        if (!hasSession || operation != null) return
        val generation = sessionGeneration
        operation = PilotOperation.REPORT_ACCESS
        launchOperation {
            val result = reportRelay.requestAccess()
            if (sessionGeneration == generation) {
                reportAccessMessage = when (result) {
                    is ReportAccessResult.Verified -> {
                        val (binding, canSubmit) = result.access
                        if (activeUid != binding.uid || !service.isCurrent(binding.uid)) return@launchOperation
                        if (localBinding?.save(binding, canSubmit) == false) {
                            Log.w("EkyWorkReports", "pilot_draft_binding_save_failed")
                            if (!clearLocalBinding() && !canSubmit) {
                                forgetReportAccess()
                                return@launchOperation
                            }
                        }
                        openReportSession(service, binding, canQueue = canSubmit, submitVerified = canSubmit)
                        R.string.pilot_report_access_verified
                    }
                    ReportAccessResult.Denied -> {
                        forgetReportAccess()
                        R.string.pilot_report_access_denied
                    }
                    ReportAccessResult.Unavailable -> R.string.pilot_report_access_failed
                    ReportAccessResult.SessionChanged -> reportAccessMessage
                }
            }
        }
    }

    private var inForeground = false

    fun setForeground(visible: Boolean) {
        inForeground = visible
        if (visible) deliverPending() else deliveryJob?.cancel()
    }

    fun retryReports() = deliverPending()

    private fun openReportSession(
        service: PilotIdentity,
        binding: VerifiedDraftBinding,
        canQueue: Boolean,
        submitVerified: Boolean,
    ) {
        if (!service.isCurrent(binding.uid)) return
        val store = DraftDatabase.shared(app)
        val queue = RoomWorkReportQueue(store, OutboxClock.android(app))
        drafts = draftEditor.open(binding, { service.isCurrent(binding.uid) }, ::clearDeliverySession) { session ->
            val restriction = AtomicReference<PilotAccessLoss?>()
            accessLoss = restriction
            this.canQueue = canQueue
            val outbox = WorkReportOutbox(binding, queue) {
                viewModelScope.launch { if (draftEditor.guard === session) deliverPending() }
            }
            val draftGuard = object : DeliverySessionGuard {
                override fun <T> whenCurrent(action: () -> T): T? = session.whenCurrent {
                    if (restriction.get() == PilotAccessLoss.BINDING) null else action()
                }
            }
            DraftViewModel(WorkReportDrafts(binding, RoomDraftStore(store)), outbox, draftGuard) {
                this.canQueue && restriction.get() == null
            }
        }
        val draftGuard = checkNotNull(draftEditor.guard)
        if (!submitVerified) clearDeliverySession()
        if (this.canQueue != canQueue || (!canQueue && accessLoss.get() == PilotAccessLoss.SUBMISSION)) {
            draftGuard.whenCurrent {
                this.canQueue = canQueue
                if (!canQueue) accessLoss.compareAndSet(PilotAccessLoss.SUBMISSION, null)
            }
        }
        if (accessLoss.get() != null) return
        if (submitVerified && deliverySession == null) {
            openDeliverySession(service, draftGuard, queue)
        }
        delivery?.confirmAuthentication()
        deliverPending()
    }

    private fun openDeliverySession(
        service: PilotIdentity,
        draftGuard: VerifiedDeliverySession,
        queue: RoomWorkReportQueue,
    ) {
        val reportRelay = relay ?: return
        val binding = draftGuard.binding
        val session = VerifiedDeliverySession(binding, canSubmit = true) { service.isCurrent(binding.uid) }
        val restriction = accessLoss
        deliverySession = session
        delivery = ForegroundWorkReportDelivery(session, queue) { id, bytes, reservePost ->
            reportRelay.submitReport(session, id, bytes, reservePost) { loss ->
                session.whenCurrent {
                    draftGuard.whenCurrent {
                        // Persist the denial even if the activity stops before Room publishes the result.
                        restriction.set(loss)
                        if (loss == PilotAccessLoss.BINDING || localBinding?.save(binding, canQueue = false) == false) {
                            clearLocalBinding()
                        }
                    }
                }
            }
        }
        canDeliver = true
    }

    private fun deliverPending() {
        val sender = delivery ?: return
        if (!inForeground || deliveryJob?.isActive == true) return
        val restriction = accessLoss
        delivering = true
        viewModelScope.launch(start = CoroutineStart.LAZY) {
            val attempt = currentCoroutineContext()[Job]
            try {
                withContext(Dispatchers.IO) { sender.deliverPending { restriction.get() == null } }
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                Log.w("EkyWorkReports", "pilot_report_delivery_failed")
            } finally {
                if (deliveryJob === attempt) {
                    delivering = false
                    when (restriction.get()) {
                        PilotAccessLoss.BINDING -> {
                            forgetReportAccess()
                            reportAccessMessage = R.string.pilot_report_access_denied
                        }
                        PilotAccessLoss.SUBMISSION -> dropSubmissionAccess()
                        null -> Unit
                    }
                }
            }
        }.also { job ->
            deliveryJob = job
            job.start()
        }
    }

    private fun dropSubmissionAccess() {
        val service = identity ?: return
        val binding = deliverySession?.binding ?: return
        sessionGeneration++
        if (localBinding?.save(binding, canQueue = false) == false && !clearLocalBinding()) {
            forgetReportAccess()
            return
        }
        openReportSession(service, binding, canQueue = false, submitVerified = false)
    }

    private fun forgetReportAccess() {
        clearReportSession()
        sessionGeneration++
        if (!clearLocalBinding()) signOutAfterBindingFailure()
    }

    private fun signOutAfterBindingFailure() {
        val service = identity ?: return
        val uid = activeUid ?: return
        val generation = sessionGeneration
        viewModelScope.launch {
            if (sessionGeneration != generation || !service.isCurrent(uid)) return@launch
            service.signOut()
            signInMessage = R.string.pilot_draft_binding_storage_failed
        }
    }

    private fun clearLocalBinding(): Boolean {
        if (localBinding?.clear() != false) return true
        Log.w("EkyWorkReports", "pilot_draft_binding_clear_failed")
        return false
    }

    private fun clearReportSession() {
        clearDeliverySession()
        draftEditor.close()
        canQueue = false
        drafts = null
    }

    private fun clearDeliverySession() {
        deliverySession?.close()
        deliverySession = null
        deliveryJob?.cancel()
        deliveryJob = null
        delivery = null
        canDeliver = false
        delivering = false
    }

    private fun launchOperation(action: suspend () -> Unit) {
        viewModelScope.launch {
            try {
                action()
            } finally {
                hasSession = identity?.hasSession == true
                operation = null
            }
        }
    }

    override fun onCleared() {
        stopObservingSession?.invoke()
        clearReportSession()
    }
}

private fun SignInResult.message(): Int = when (this) {
    SignInResult.SIGNED_IN -> R.string.pilot_signed_in
    SignInResult.CANCELLED -> R.string.pilot_sign_in_cancelled
    SignInResult.NO_GOOGLE_ACCOUNT -> R.string.pilot_google_account_unavailable
    SignInResult.GOOGLE_CREDENTIAL_FAILED -> R.string.pilot_google_credential_failed
    SignInResult.NETWORK_FAILED -> R.string.pilot_network_failed
    SignInResult.FAILED -> R.string.pilot_sign_in_failed
}
