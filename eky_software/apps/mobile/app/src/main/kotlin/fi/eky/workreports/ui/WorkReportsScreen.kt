package fi.eky.workreports.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import fi.eky.workreports.R
import fi.eky.workreports.application.DeliveryFailure
import fi.eky.workreports.application.DraftDeliveryState

private val lightColors = lightColorScheme(
    primary = Color(0xFF185398),
    background = Color(0xFFF0F4FA),
    surface = Color.White,
    onSurface = Color(0xFF17263B),
    surfaceVariant = Color(0xFFE5EDF8),
)
private val darkColors = darkColorScheme(
    primary = Color(0xFFA4C9FF),
    background = Color(0xFF141D2B),
    surface = Color(0xFF1A2536),
    surfaceVariant = Color(0xFF28374D),
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun WorkReportsScreen(
    model: DraftViewModel,
    actions: @Composable RowScope.() -> Unit = {},
) {
    BackHandler(enabled = model.page != DraftPage.LIST) { model.back() }

    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) darkColors else lightColors) {
        Scaffold(
            containerColor = MaterialTheme.colorScheme.background,
            contentWindowInsets = WindowInsets.safeDrawing,
            topBar = {
                TopAppBar(
                    title = {
                        val title = when (model.page) {
                            DraftPage.LIST -> R.string.reports
                            DraftPage.EDIT -> R.string.draft
                            DraftPage.REVIEW -> R.string.review
                        }
                        Text(stringResource(title))
                    },
                    actions = actions,
                    navigationIcon = {
                        if (model.page != DraftPage.LIST) {
                            TextButton(
                                onClick = model::back,
                                enabled = !model.busy && (model.page == DraftPage.REVIEW || model.canEdit),
                                modifier = Modifier.testTag("back"),
                            ) { Text(stringResource(R.string.back)) }
                        }
                    },
                )
            },
        ) { insets ->
            Box(
                Modifier.fillMaxSize().padding(insets).consumeWindowInsets(insets).imePadding(),
                contentAlignment = Alignment.TopCenter,
            ) {
                Column(Modifier.widthIn(max = 860.dp).fillMaxSize()) {
                    if (model.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                    if (model.actionFailed) {
                        Notice(R.string.operation_failed, model::retryLoad)
                    }
                    when (model.page) {
                        DraftPage.LIST -> DraftList(model)
                        DraftPage.EDIT -> {
                            SaveIndicator(model)
                            DraftEditor(model, Modifier.weight(1f))
                        }
                        DraftPage.REVIEW -> {
                            model.deliveryState?.let { state ->
                                DeliveryStatus(
                                    state,
                                    model.deliveryFailure,
                                    Modifier.padding(horizontal = 20.dp, vertical = 8.dp)
                                        .semantics { liveRegion = LiveRegionMode.Polite },
                                )
                            }
                            DraftReviewScreen(
                                model.content,
                                checkNotNull(model.reportId),
                                Modifier.weight(1f),
                                submission = if (model.deliveryState == null) {
                                    { SubmissionControls(model) }
                                } else null,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DraftList(model: DraftViewModel) {
    LazyColumn(
        Modifier.fillMaxSize().padding(horizontal = 20.dp).testTag("draft-list"),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            Button(
                onClick = model::create,
                enabled = !model.busy,
                modifier = Modifier.testTag("new-draft"),
            ) { Text(stringResource(R.string.new_report)) }
        }
        if (model.items.isEmpty() && !model.busy && !model.actionFailed) {
            item { Text(stringResource(R.string.no_drafts), Modifier.testTag("no-drafts")) }
        }
        items(model.items, key = { it.reportId.toString() }) { draft ->
            Card(
                Modifier.fillMaxWidth()
                    .testTag("draft-row-${draft.reportId}")
                    .clickable(enabled = !model.busy) { model.open(draft.reportId) },
            ) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        draft.title.ifBlank { stringResource(R.string.untitled) },
                        style = MaterialTheme.typography.titleMedium,
                    )
                    val site = draft.siteName.ifBlank { draft.siteAddress }
                    if (site.isNotBlank()) Text(site)
                    val state = draft.deliveryState
                    if (state == null) {
                        Text(stringResource(R.string.draft), style = MaterialTheme.typography.labelMedium)
                    } else {
                        DeliveryStatus(state, draft.deliveryFailure)
                    }
                }
            }
        }
    }
}


@Composable
private fun SubmissionControls(model: DraftViewModel) {
    when (model.submissionIssue) {
        SubmissionIssue.INVALID -> Text(stringResource(R.string.submit_invalid), color = MaterialTheme.colorScheme.error)
        SubmissionIssue.TOO_LARGE -> Text(stringResource(R.string.submit_too_large), color = MaterialTheme.colorScheme.error)
        null -> Unit
    }
    Text(stringResource(R.string.submit_locks), style = MaterialTheme.typography.bodyMedium)
    Button(onClick = model::submit, enabled = model.canSubmit, modifier = Modifier.testTag("submit-draft")) {
        Text(stringResource(R.string.submit_report))
    }
}

@Composable
private fun DeliveryStatus(
    state: DraftDeliveryState,
    failure: DeliveryFailure?,
    modifier: Modifier = Modifier,
) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            stringResource(deliveryLabel(state)),
            Modifier.testTag("delivery-state-${state.storedValue}"),
            style = MaterialTheme.typography.labelLarge,
        )
        if (state == DraftDeliveryState.ACTION_REQUIRED) {
            Text(
                stringResource(deliveryAction(failure)),
                Modifier.testTag("delivery-action"),
                style = MaterialTheme.typography.bodyMedium,
            )
        }
    }
}

private fun deliveryAction(failure: DeliveryFailure?): Int = when (failure) {
    DeliveryFailure.AUTHENTICATION -> R.string.delivery_action_sign_in
    DeliveryFailure.ACCOUNT_UNAVAILABLE -> R.string.delivery_action_account_unavailable
    DeliveryFailure.AUTHORIZATION -> R.string.delivery_action_authorization
    DeliveryFailure.APP_CHECK -> R.string.delivery_action_app_check
    DeliveryFailure.CONTEXT_MISMATCH -> R.string.delivery_action_binding
    DeliveryFailure.INVALID_REPORT -> R.string.delivery_action_invalid_report
    DeliveryFailure.CONFLICT -> R.string.delivery_action_conflict
    DeliveryFailure.UNEXPECTED_RESPONSE, null -> R.string.delivery_action_support
}

private fun deliveryLabel(state: DraftDeliveryState): Int = when (state) {
    DraftDeliveryState.QUEUED -> R.string.delivery_queued
    DraftDeliveryState.RETRY_WAIT -> R.string.delivery_retry_wait
    DraftDeliveryState.ACTION_REQUIRED -> R.string.delivery_action_required
    DraftDeliveryState.RECEIVED -> R.string.delivery_received
}

@Composable
private fun SaveIndicator(model: DraftViewModel) {
    val status = model.saveStatus
    var confirmReopen by rememberSaveable(model.reportId?.toString()) { mutableStateOf(false) }
    if (status == SaveStatus.CONFLICT && confirmReopen) {
        AlertDialog(
            onDismissRequest = { confirmReopen = false },
            title = { Text(stringResource(R.string.reopen_saved_draft)) },
            text = { Text(stringResource(R.string.reopen_saved_draft_confirmation)) },
            confirmButton = {
                TextButton(onClick = {
                    confirmReopen = false
                    model.reopenSavedVersion()
                }) { Text(stringResource(R.string.reopen_saved_draft)) }
            },
            dismissButton = {
                TextButton(onClick = { confirmReopen = false }) { Text(stringResource(R.string.cancel)) }
            },
        )
    }
    val message = when (status) {
        SaveStatus.SAVED -> R.string.saved
        SaveStatus.SAVING -> R.string.saving
        SaveStatus.FAILED -> R.string.save_failed
        SaveStatus.CONFLICT -> R.string.save_conflict
    }
    Surface(color = MaterialTheme.colorScheme.surfaceVariant) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp),
        ) {
            Text(
                stringResource(message),
                Modifier.testTag("save-status-${status.name.lowercase()}")
                    .semantics { liveRegion = LiveRegionMode.Polite },
                style = MaterialTheme.typography.bodyMedium,
            )
            if (status == SaveStatus.FAILED) {
                TextButton(onClick = model::retrySave, modifier = Modifier.testTag("retry-save")) {
                    Text(stringResource(R.string.retry))
                }
            }
            if (status == SaveStatus.CONFLICT) {
                TextButton(onClick = { confirmReopen = true }, enabled = !model.busy) {
                    Text(stringResource(R.string.reopen_saved_draft))
                }
            }
            if (model.nextPage != null && status == SaveStatus.FAILED) {
                TextButton(onClick = model::keepEditing) { Text(stringResource(R.string.keep_editing)) }
            }
        }
    }
}

@Composable
private fun Notice(message: Int, onRetry: () -> Unit) {
    Surface(color = MaterialTheme.colorScheme.errorContainer) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp)) {
            Text(stringResource(message), Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            TextButton(onClick = onRetry, modifier = Modifier.testTag("retry-load")) { Text(stringResource(R.string.retry)) }
        }
    }
}
