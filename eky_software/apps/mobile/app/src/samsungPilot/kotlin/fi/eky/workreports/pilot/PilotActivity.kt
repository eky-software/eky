package fi.eky.workreports.pilot

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.TextButton
import androidx.compose.material3.Text
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.activity.compose.BackHandler
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import fi.eky.workreports.R
import fi.eky.workreports.ui.WorkReportsScreen
import kotlinx.coroutines.launch

class PilotActivity : ComponentActivity() {
    private val model: PilotViewModel by viewModels {
        viewModelFactory { initializer { PilotViewModel(application as PilotApplication) } }
    }

    private var showingAccount by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            MaterialTheme(colorScheme = pilotColors) {
                val drafts = model.drafts
                if (drafts != null && !showingAccount) {
                    key(drafts) {
                        WorkReportsScreen(drafts) {
                            if (model.canDeliver) {
                                TextButton(onClick = model::retryReports, enabled = !model.delivering) {
                                    Text(stringResource(R.string.pilot_retry_reports))
                                }
                            }
                            TextButton(onClick = { showingAccount = true }) {
                                Text(stringResource(R.string.pilot_account))
                            }
                        }
                    }
                } else {
                    BackHandler(enabled = drafts != null) { showingAccount = false }
                    PilotScreen(model, onSignIn = ::signIn, onOpenReports = { showingAccount = false })
                }
            }
        }
    }

    override fun onStart() {
        super.onStart()
        model.setForeground(true)
    }

    override fun onStop() {
        model.setForeground(false)
        super.onStop()
    }

    private fun signIn() {
        lifecycleScope.launch {
            model.signIn(this@PilotActivity)
        }
    }
}

private val pilotColors = lightColorScheme(
    primary = Color(0xFF14548A),
    onSurface = Color(0xFF172536),
    surface = Color(0xFFF1F5F9),
)

@Composable
private fun PilotScreen(
    model: PilotViewModel,
    onSignIn: () -> Unit,
    onOpenReports: () -> Unit,
) {
    Surface(modifier = Modifier.fillMaxSize()) {
        Box(modifier = Modifier.safeDrawingPadding(), contentAlignment = Alignment.TopCenter) {
            Column(
                modifier = Modifier.widthIn(max = 560.dp)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 24.dp, vertical = 32.dp),
                verticalArrangement = Arrangement.spacedBy(24.dp),
            ) {
                Text(
                    stringResource(R.string.pilot_app_label),
                    style = MaterialTheme.typography.headlineSmall,
                    modifier = Modifier.semantics { heading() },
                )

                val issue = model.setupIssue
                if (issue != null) {
                    PilotStatus(issue)
                } else {
                    PilotSignIn(model, onSignIn)
                    PilotAppCheck(model)
                    PilotReportAccess(model)
                    if (model.drafts != null) {
                        Button(onClick = onOpenReports) { Text(stringResource(R.string.reports)) }
                        if (!model.canDeliver) PilotStatus(R.string.pilot_submit_unavailable)
                    }
                }
            }
        }
    }
}

@Composable
private fun PilotSignIn(model: PilotViewModel, onSignIn: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        PilotHeading(R.string.pilot_sign_in_heading)
        PilotStatus(if (model.hasSession) R.string.pilot_session_saved else R.string.pilot_no_session)
        if (model.hasSession) {
            OutlinedButton(onClick = model::signOut, enabled = model.operation == null) {
                Text(stringResource(R.string.pilot_sign_out))
            }
        } else {
            Text(stringResource(R.string.pilot_sign_in_hint))
            Button(onClick = onSignIn, enabled = model.operation == null) {
                Text(stringResource(R.string.pilot_sign_in))
            }
        }
        val message = when (model.operation) {
            PilotOperation.CHOOSE_GOOGLE_ACCOUNT -> R.string.pilot_choosing_google_account
            PilotOperation.SIGN_IN -> R.string.pilot_signing_in
            PilotOperation.SIGN_OUT -> R.string.pilot_signing_out
            else -> model.signInMessage
        }
        message?.let { PilotStatus(it) }
    }
}

@Composable
private fun PilotAppCheck(model: PilotViewModel) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        PilotHeading(R.string.pilot_app_check_heading)
        PilotStatus(
            if (model.operation == PilotOperation.APP_CHECK) R.string.pilot_app_check_running
            else model.appCheckMessage,
        )
        OutlinedButton(onClick = model::requestAppCheck, enabled = model.operation == null) {
            Text(stringResource(R.string.pilot_app_check))
        }
    }
}

@Composable
private fun PilotReportAccess(model: PilotViewModel) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        PilotHeading(R.string.pilot_report_access_heading)
        PilotStatus(when {
            model.operation == PilotOperation.REPORT_ACCESS -> R.string.pilot_report_access_running
            model.hasSession -> model.reportAccessMessage
            else -> R.string.pilot_report_access_sign_in
        })
        OutlinedButton(
            onClick = model::requestReportAccess,
            enabled = model.hasSession && model.operation == null,
        ) {
            Text(stringResource(R.string.pilot_report_access_check))
        }
    }
}

@Composable
private fun PilotHeading(label: Int) {
    Text(
        stringResource(label),
        style = MaterialTheme.typography.titleMedium,
        modifier = Modifier.semantics { heading() },
    )
}

@Composable
private fun PilotStatus(message: Int) {
    Text(
        stringResource(message),
        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
    )
}
