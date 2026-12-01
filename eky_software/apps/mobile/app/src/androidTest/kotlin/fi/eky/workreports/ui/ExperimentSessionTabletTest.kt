package fi.eky.workreports.ui

import android.content.Intent
import android.util.Base64
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.text.AnnotatedString
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import fi.eky.workreports.ExperimentDatabase
import fi.eky.workreports.OfflineExperimentActivity
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportDrafts
import fi.eky.workreports.background.EmulatorDeliverySessions
import fi.eky.workreports.data.local.RoomDraftStore
import fi.eky.workreports.data.remote.EmulatorWorkReportTransport
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit

class ExperimentSessionTabletTest {
    @get:Rule
    val compose = createEmptyComposeRule()

    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private val project = EmulatorWorkReportTransport.DEMO_PROJECT

    @Test
    fun unsavedEditorSurvivesSameSessionRecreationAndIsRetiredOnWorkerSwitch() {
        verifySwitch(nextWorker = "worker-b", nextCompany = "company-a", recreateAcrossSwitch = true)
    }

    @Test
    fun companySwitchReplacesTheVisibleEditorEvenWithTheSameWorker() {
        verifySwitch(nextWorker = "worker-a", nextCompany = "company-b", recreateAcrossSwitch = false)
    }

    private fun verifySwitch(nextWorker: String, nextCompany: String, recreateAcrossSwitch: Boolean) {
        val bindingA = VerifiedDraftBinding(project, project, "worker-a", "company-a")
        val bindingB = bindingA.copy(uid = nextWorker, cloudCompanyId = nextCompany)
        val database = ExperimentDatabase.get(context)
        val draftsA = WorkReportDrafts(bindingA, RoomDraftStore(database))
        val draftsB = WorkReportDrafts(bindingB, RoomDraftStore(database))
        val createdA = draftsA.create()
        val createdB = draftsB.create()
        val privateTitle = "Ensimmäisen sidonnan tallennettu raportti"
        val ownTitle = "Uuden sidonnan oma raportti"
        val a = checkNotNull(draftsA.save(createdA.reportId, createdA.revision, createdA.content.copy(title = privateTitle)))
        val b = checkNotNull(draftsB.save(createdB.reportId, createdB.revision, createdB.content.copy(title = ownTitle)))
        val sql = database.openHelper.writableDatabase
        sql.execSQL(
            """
            CREATE TRIGGER fail_session_tablet_save BEFORE UPDATE ON drafts
            WHEN OLD.reportId = '${a.reportId}'
            BEGIN SELECT RAISE(ABORT, 'Synthetic save failure'); END
            """.trimIndent()
        )
        EmulatorDeliverySessions.clear(context)
        try {
            activate(bindingA)
            val intent = Intent(context, OfflineExperimentActivity::class.java)
                .putExtra(OfflineExperimentActivity.BACKGROUND_SESSION, true)
            ActivityScenario.launch<OfflineExperimentActivity>(intent).use { scenario ->
                awaitTag("draft-row-${a.reportId}")
                compose.onNodeWithTag("draft-row-${b.reportId}").assertDoesNotExist()
                compose.onNodeWithTag("draft-row-${a.reportId}").performClick()
                val title = awaitTag("report-title")
                val pendingTitle = "Vanhan istunnon keskeneräinen muutos"
                title.performTextReplacement(pendingTitle)
                awaitTag("save-status-failed")
                assertEquals(a, draftsA.open(a.reportId))

                scenario.recreate()
                awaitTag("report-title").assertTextContains(pendingTitle)
                awaitTag("save-status-failed")
                val lateInput = checkNotNull(
                    compose.onNodeWithTag("report-title").fetchSemanticsNode()
                        .config[SemanticsActions.SetText].action
                )
                val lateRetry = checkNotNull(
                    compose.onNodeWithTag("retry-save").fetchSemanticsNode().config[SemanticsActions.OnClick].action
                )
                sql.execSQL("DROP TRIGGER fail_session_tablet_save")

                if (recreateAcrossSwitch) scenario.moveToState(Lifecycle.State.CREATED)
                activate(bindingB)
                if (recreateAcrossSwitch) {
                    scenario.recreate()
                    scenario.moveToState(Lifecycle.State.RESUMED)
                }
                awaitTag("draft-row-${b.reportId}")
                compose.onNodeWithTag("draft-row-${a.reportId}").assertDoesNotExist()
                compose.onNodeWithTag("report-title").assertDoesNotExist()
                compose.onNodeWithText(privateTitle).assertDoesNotExist()
                compose.onNodeWithText(pendingTitle).assertDoesNotExist()

                // A late editor callback from the previous UI must not modify the old draft.
                instrumentation.runOnMainSync {
                    lateInput(AnnotatedString("Vanha myöhäinen muokkaus"))
                    lateRetry()
                }
                assertNull(draftsB.open(a.reportId))
                assertNull(draftsB.save(a.reportId, a.revision, a.content.copy(title = "Väärän sidonnan kirjoitus")))

                compose.onNodeWithTag("draft-row-${b.reportId}").performClick()
                awaitTag("report-title").assertTextContains(ownTitle)
                compose.onNodeWithTag("report-title").performTextReplacement("Uuden sidonnan oma muokkaus")
                awaitTag("save-status-saved")
                assertEquals("Uuden sidonnan oma muokkaus", draftsB.open(b.reportId)?.content?.title)
                assertEquals(a, draftsA.open(a.reportId))
            }
        } finally {
            EmulatorDeliverySessions.clear(context)
            sql.execSQL("DROP TRIGGER IF EXISTS fail_session_tablet_save")
        }
    }

    private fun awaitTag(tag: String) = compose.onNodeWithTag(tag).also {
        compose.waitUntil(10_000) { compose.onAllNodes(hasTestTag(tag)).fetchSemanticsNodes().isNotEmpty() }
    }

    // Exercises actual debug verification against a synthetic loopback-only binding endpoint.
    private fun activate(binding: VerifiedDraftBinding) {
        val header = JSONObject().put("alg", "none")
        val claims = JSONObject().put("sub", binding.uid).put("aud", project)
            .put("iss", "https://securetoken.google.com/$project")
        val token = "${base64(header)}.${base64(claims)}."
        val body = JSONObject().put("responseVersion", 1).put("uid", binding.uid)
            .put(
                "source",
                JSONObject().put("environmentId", project).put("firebaseProjectId", project)
                    .put("cloudCompanyId", binding.cloudCompanyId)
            )
            .put("actions", JSONArray().put("submitOwn")).toString().toByteArray()
        ServerSocket().use { server ->
            server.reuseAddress = true
            server.soTimeout = 5_000
            server.bind(InetSocketAddress("127.0.0.1", 15001))
            val answer = FutureTask {
                server.accept().use { connection ->
                    connection.soTimeout = 5_000
                    val input = connection.getInputStream().bufferedReader()
                    check(input.readLine() == "GET /$project/us-central1/authorizationProbe/v1/me/report-access HTTP/1.1")
                    while (input.readLine()?.isNotEmpty() == true) Unit
                    val headers = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nCache-Control: no-store\r\n" +
                        "Content-Length: ${body.size}\r\nConnection: close\r\n\r\n"
                    connection.getOutputStream().apply { write(headers.toByteArray()); write(body); flush() }
                }
            }
            Thread(answer, "synthetic-binding-reply").apply { isDaemon = true; start() }
            assertEquals(binding, EmulatorDeliverySessions.activate(context, binding.uid, token, "s".repeat(43)))
            answer.get(5, TimeUnit.SECONDS)
        }
    }

    private fun base64(value: JSONObject): String = Base64.encodeToString(
        value.toString().toByteArray(),
        Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP,
    )
}
