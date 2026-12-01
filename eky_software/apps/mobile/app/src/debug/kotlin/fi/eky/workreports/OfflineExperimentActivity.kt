package fi.eky.workreports

import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportDrafts
import fi.eky.workreports.application.WorkReportOutbox
import fi.eky.workreports.background.EmulatorDeliverySession
import fi.eky.workreports.background.EmulatorDeliverySessions
import fi.eky.workreports.background.ReportDeliveryScheduler
import fi.eky.workreports.data.local.DraftDatabase
import fi.eky.workreports.data.local.OutboxClock
import fi.eky.workreports.data.local.RoomDraftStore
import fi.eky.workreports.data.local.RoomWorkReportQueue
import fi.eky.workreports.ui.DraftViewModel
import fi.eky.workreports.ui.WorkReportsScreen
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

internal object ExperimentDatabase {
    @Volatile private var database: DraftDatabase? = null

    fun get(context: Context): DraftDatabase =
        database ?: synchronized(this) {
            database ?: DraftDatabase.open(context).also { database = it }
        }
}

class OfflineExperimentActivity : ComponentActivity() {
    private val models: ExperimentModels by viewModels {
        viewModelFactory { initializer { ExperimentModels() } }
    }
    private var displayModel by mutableStateOf<DraftViewModel?>(null)
    private var useVerifiedSession = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        useVerifiedSession = intent.getBooleanExtra(BACKGROUND_SESSION, false)
        if (useVerifiedSession) {
            showVerifiedSession()
            lifecycleScope.launch {
                repeatOnLifecycle(Lifecycle.State.STARTED) {
                    EmulatorDeliverySessions.activeKey.collect { showVerifiedSession() }
                }
            }
        } else {
            val binding = when (intent.getStringExtra(TEST_BINDING)) {
                "other-worker" -> defaultBinding.copy(uid = "synthetic-worker-2")
                "other-company" -> defaultBinding.copy(cloudCompanyId = "synthetic-company-2")
                else -> defaultBinding
            }
            show(binding)
        }
        setContent {
            displayModel?.let { model ->
                key(model) { WorkReportsScreen(model) }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        if (!useVerifiedSession) return
        val session = showVerifiedSession() ?: return
        lifecycleScope.launch(Dispatchers.IO) {
            ReportDeliveryScheduler(applicationContext).reconcile(session.binding)
        }
    }

    private fun showVerifiedSession(): EmulatorDeliverySession? {
        val session = EmulatorDeliverySessions.current(applicationContext)
        if (session != null && session.guard.whenCurrent { show(session.binding, session) } != null) {
            return session
        }
        displayModel = null
        models.retire()
        return null
    }

    private fun show(binding: VerifiedDraftBinding, session: EmulatorDeliverySession? = null) {
        val scope = DraftScope(binding, session?.key?.generation)
        displayModel = models.forScope(scope) {
            val app = applicationContext
            val database = ExperimentDatabase.get(app)
            val queue = RoomWorkReportQueue(database, OutboxClock.android(app))
            val scheduler = ReportDeliveryScheduler(app)
            val outbox = WorkReportOutbox(binding, queue) { queueId ->
                session?.guard?.whenCurrent { scheduler.schedule(queueId) }
            }
            DraftViewModel(
                WorkReportDrafts(binding, RoomDraftStore(database)),
                outbox,
                sessionGuard = session?.guard,
            )
        }
    }

    companion object {
        internal const val BACKGROUND_SESSION = "fi.eky.workreports.offline.WR02_BACKGROUND_SESSION"
        internal const val TEST_BINDING = "fi.eky.workreports.offline.TEST_BINDING"
        private val defaultBinding =
            VerifiedDraftBinding("offline-experiment", "synthetic-project", "synthetic-worker", "synthetic-company")
    }
}

private data class DraftScope(val binding: VerifiedDraftBinding, val generation: UUID?)

private class ExperimentModels : ViewModel() {
    private val store = ViewModelStore()
    private var scope: DraftScope? = null
    private var model: DraftViewModel? = null

    fun forScope(newScope: DraftScope, create: () -> DraftViewModel): DraftViewModel {
        if (scope == newScope) return checkNotNull(model)
        retire()
        val factory = viewModelFactory { initializer { create() } }
        val newModel = ViewModelProvider.create(store, factory)[DraftViewModel::class]
        scope = newScope
        model = newModel
        return newModel
    }

    fun retire() {
        model?.closeSession()
        model = null
        scope = null
        store.clear()
    }

    override fun onCleared() = retire()
}
