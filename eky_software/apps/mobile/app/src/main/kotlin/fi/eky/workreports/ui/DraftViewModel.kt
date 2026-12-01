package fi.eky.workreports.ui

import android.util.Log
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import fi.eky.workreports.application.DeliveryFailure
import fi.eky.workreports.application.DeliverySessionGuard
import fi.eky.workreports.application.DraftDeliveryState
import fi.eky.workreports.application.DraftListItem
import fi.eky.workreports.application.StoredDraft
import fi.eky.workreports.application.SubmitDraftResult
import fi.eky.workreports.application.WorkReportOutbox
import fi.eky.workreports.application.WorkReportDrafts
import fi.eky.workreports.domain.DraftContent
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.retryWhen
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.UUID

internal enum class DraftPage { LIST, EDIT, REVIEW }
internal enum class SaveStatus { SAVED, SAVING, FAILED, CONFLICT }
internal enum class SubmissionIssue { INVALID, TOO_LARGE }

internal class DraftViewModel(
    private val drafts: WorkReportDrafts,
    private val outbox: WorkReportOutbox? = null,
    private val sessionGuard: DeliverySessionGuard? = null,
    private val queueAllowed: () -> Boolean = { true },
) : ViewModel() {
    var page by mutableStateOf(DraftPage.LIST)
        private set
    var items by mutableStateOf(emptyList<DraftListItem>())
        private set
    var content by mutableStateOf(DraftContent())
        private set
    var reportId by mutableStateOf<UUID?>(null)
        private set
    var busy by mutableStateOf(false)
        private set
    var actionFailed by mutableStateOf(false)
        private set
    var saveStatus by mutableStateOf(SaveStatus.SAVED)
        private set
    var nextPage by mutableStateOf<DraftPage?>(null)
        private set

    var deliveryState by mutableStateOf<DraftDeliveryState?>(null)
        private set
    var deliveryFailure by mutableStateOf<DeliveryFailure?>(null)
        private set
    var submissionIssue by mutableStateOf<SubmissionIssue?>(null)
        private set

    val canSubmit: Boolean
        get() = !sessionClosed && outbox != null && queueAllowed() &&
            page == DraftPage.REVIEW && deliveryState == null && !busy

    val canEdit: Boolean
        get() = !sessionClosed && page == DraftPage.EDIT && !busy && nextPage == null && saveStatus != SaveStatus.CONFLICT

    private var saved: StoredDraft? = null
    private var saveJob: Job? = null
    private var retryAction: (() -> Unit)? = null
    private var sessionClosed by mutableStateOf(false)
    private var listObservation: Job? = null

    init {
        showList()
    }

    private fun observeList() {
        listObservation = viewModelScope.launch {
            flow { emitAll(inSession(drafts::observeList)) }
                .retryWhen { error, attempt ->
                    if (error !is Exception || error is CancellationException) return@retryWhen false
                    inSession { Log.w(LOG_TAG, "draft_list_observation_failed") }
                    delay((attempt.coerceAtMost(4) + 1) * 1_000L)
                    true
                }
                .collect { rows ->
                    currentCoroutineContext().ensureActive()
                    inSession {
                        items = rows
                        updateLockedDelivery(rows)
                    }
                }
        }
    }

    fun closeSession() {
        sessionClosed = true
        viewModelScope.cancel()
        retryAction = null
        nextPage = null
        showListContent(emptyList())
    }

    fun create() = runAction("create", { drafts.create() }, ::showEditor)

    fun open(reportId: UUID) = runAction("open", { checkNotNull(drafts.open(reportId)) }, ::showEditor)

    fun edit(change: (DraftContent) -> DraftContent) {
        if (!canEdit) return
        val changed = change(content)
        if (changed == content) return
        // A failed return to the list must not outlive the edit that supersedes it.
        actionFailed = false
        retryAction = null
        content = changed
        submissionIssue = null
        if (saveStatus == SaveStatus.FAILED) return
        saveEdits()
    }

    fun review() = leaveEditor(DraftPage.REVIEW)

    fun submit() {
        val queue = outbox ?: return
        if (!canSubmit) return
        val draft = checkNotNull(saved)
        runAction("submit", {
            if (!queueAllowed()) throw CancellationException("Draft queue access ended")
            queue.queue(draft)
        }) { result ->
            when (result) {
                is SubmitDraftResult.Locked -> {
                    submissionIssue = null
                    deliveryState = result.state
                    deliveryFailure = result.failure
                }
                SubmitDraftResult.Invalid -> submissionIssue = SubmissionIssue.INVALID
                SubmitDraftResult.TooLarge -> submissionIssue = SubmissionIssue.TOO_LARGE
                SubmitDraftResult.Conflict -> {
                    submissionIssue = null
                    page = DraftPage.EDIT
                    saveStatus = SaveStatus.CONFLICT
                }
            }
        }
    }

    fun back() {
        if (busy) return
        when (page) {
            DraftPage.LIST -> Unit
            DraftPage.EDIT -> leaveEditor(DraftPage.LIST)
            DraftPage.REVIEW -> {
                if (deliveryState == null) {
                    retryAction = null
                    actionFailed = false
                    submissionIssue = null
                    page = DraftPage.EDIT
                } else {
                    showList()
                }
            }
        }
    }

    fun retryLoad() {
        if (actionFailed && !busy) retryAction?.invoke()
    }

    fun retrySave() {
        if (page == DraftPage.EDIT && !busy && saveStatus == SaveStatus.FAILED) saveEdits()
    }

    fun reopenSavedVersion() {
        if (page != DraftPage.EDIT || saveStatus != SaveStatus.CONFLICT || busy) return
        val id = checkNotNull(reportId)
        runAction("reopen_conflicted", { checkNotNull(drafts.open(id)) }, ::showEditor)
    }

    fun keepEditing() {
        nextPage = null
    }

    private fun leaveEditor(destination: DraftPage) {
        if (!canEdit) return
        nextPage = destination
        if (saveStatus == SaveStatus.SAVED) finishNavigation()
    }

    private fun saveEdits() {
        if (saveJob?.isActive == true) return
        saveStatus = SaveStatus.SAVING
        saveJob = viewModelScope.launch {
            while (true) {
                val lastSaved = checkNotNull(saved)
                val snapshot = content
                if (lastSaved.content == snapshot) break
                val persisted = try {
                    withContext(Dispatchers.IO) {
                        inSession { drafts.save(lastSaved.reportId, lastSaved.revision, snapshot) }
                    }
                } catch (error: CancellationException) {
                    throw error
                } catch (_: Exception) {
                    Log.w(LOG_TAG, "draft_save_failed")
                    saveStatus = SaveStatus.FAILED
                    return@launch
                }
                if (persisted == null) {
                    Log.w(LOG_TAG, "draft_revision_conflict")
                    saveStatus = SaveStatus.CONFLICT
                    nextPage = null
                    return@launch
                }
                saved = persisted
            }
            saveStatus = SaveStatus.SAVED
            finishNavigation()
        }
    }

    private fun finishNavigation() {
        val destination = nextPage ?: return
        nextPage = null
        if (destination == DraftPage.LIST) {
            showList()
        } else {
            page = destination
        }
    }

    private fun showList() = runAction("list", drafts::list, ::showListContent)

    private fun showListContent(rows: List<DraftListItem>) {
        items = rows
        reportId = null
        saved = null
        content = DraftContent()
        deliveryState = null
        deliveryFailure = null
        submissionIssue = null
        page = DraftPage.LIST
    }

    private fun showEditor(draft: StoredDraft) {
        saved = draft
        reportId = draft.reportId
        content = draft.content
        saveStatus = SaveStatus.SAVED
        deliveryState = draft.deliveryState
        deliveryFailure = draft.deliveryFailure
        submissionIssue = null
        page = if (draft.deliveryState == null) DraftPage.EDIT else DraftPage.REVIEW
    }

    private fun updateLockedDelivery(rows: List<DraftListItem>) {
        val state = deliveryState
        if (page != DraftPage.REVIEW || state == null || state == DraftDeliveryState.RECEIVED) return
        val row = rows.firstOrNull { it.reportId == reportId } ?: return
        deliveryState = row.deliveryState ?: return
        deliveryFailure = row.deliveryFailure
    }

    private fun <T> inSession(action: () -> T): T {
        val guard = sessionGuard ?: return action()
        val result = guard.whenCurrent { Result.success(action()) }
            ?: throw CancellationException("Draft session ended")
        return result.getOrThrow()
    }

    private fun <T> runAction(phase: String, load: () -> T, complete: (T) -> Unit) {
        if (sessionClosed || busy) return
        busy = true
        actionFailed = false
        retryAction = { runAction(phase, load, complete) }
        // A fresh subscription reads any commits made during the explicit Room action.
        listObservation?.cancel()
        viewModelScope.launch {
            try {
                val loaded = withContext(Dispatchers.IO) { inSession(load) }
                inSession { complete(loaded) }
                retryAction = null
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                Log.w(LOG_TAG, "draft_${phase}_failed")
                actionFailed = true
            } finally {
                busy = false
                if (!sessionClosed) observeList()
            }
        }
    }

    private companion object {
        const val LOG_TAG = "EkyWorkReports"
    }
}
