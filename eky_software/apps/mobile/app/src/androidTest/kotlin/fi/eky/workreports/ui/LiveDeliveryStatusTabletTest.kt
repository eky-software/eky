package fi.eky.workreports.ui

import android.database.sqlite.SQLiteConstraintException
import android.graphics.Bitmap
import androidx.activity.compose.setContent
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.room.Room
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import fi.eky.workreports.OfflineExperimentActivity
import fi.eky.workreports.R
import fi.eky.workreports.application.DeliveryAttemptResult
import fi.eky.workreports.application.DeliveryFailure
import fi.eky.workreports.application.DraftDeliveryState
import fi.eky.workreports.application.DraftListItem
import fi.eky.workreports.application.DraftStore
import fi.eky.workreports.application.StoredDraft
import fi.eky.workreports.application.SubmitDraftResult
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportDrafts
import fi.eky.workreports.application.WorkReportOutbox
import fi.eky.workreports.data.local.DraftDatabase
import fi.eky.workreports.data.local.OutboxClock
import fi.eky.workreports.data.local.OutboxClockReading
import fi.eky.workreports.data.local.RoomDraftStore
import fi.eky.workreports.data.local.RoomWorkReportQueue
import fi.eky.workreports.data.remote.EmulatorWorkReportTransport
import fi.eky.workreports.domain.DraftContent
import fi.eky.workreports.domain.DraftSite
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.onEach
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class LiveDeliveryStatusTabletTest {
    @get:Rule
    val compose = createEmptyComposeRule()

    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private val owner = VerifiedDraftBinding(
        EmulatorWorkReportTransport.DEMO_PROJECT, EmulatorWorkReportTransport.DEMO_PROJECT,
        "worker-a", "company-a",
    )
    private val receipt = "2026-11-25T10:20:30.123456Z"

    @Test
    fun visibleListAndOpenLockedReviewFollowCommittedDelivery() = withDatabase { database ->
        var elapsed = 0L
        val drafts = WorkReportDrafts(owner, RoomDraftStore(database))
        val queue = queue(database) { elapsed }
        val outbox = WorkReportOutbox(owner, queue)
        withScreen(drafts, outbox) {
            awaitDisplayed(hasTestTag("no-drafts"))
            val draft = createReport(drafts, "Kylpyhuoneen synteettinen raportti")
            val lock = outbox.queue(draft) as SubmitDraftResult.Locked
            assertListState(draft.reportId, DraftDeliveryState.QUEUED)

            val claim = checkNotNull(queue.claim(owner, draft.reportId))
            assertListState(draft.reportId, DraftDeliveryState.RETRY_WAIT)
            capture("list-waiting")
            openLockedReview(draft.reportId)
            assertReviewState(DraftDeliveryState.RETRY_WAIT)

            val sqlite = database.openHelper.writableDatabase
            sqlite.execSQL("""
                CREATE TRIGGER reject_live_receipt BEFORE UPDATE OF cloudReceivedAt ON report_outbox
                WHEN NEW.cloudReceivedAt IS NOT NULL
                BEGIN SELECT RAISE(ABORT, 'synthetic receipt write rejection'); END
            """.trimIndent())
            try {
                assertThrows(SQLiteConstraintException::class.java) {
                    queue.finish(owner, claim, DeliveryAttemptResult.Accepted(receipt))
                }
                val pending = checkNotNull(queue.read(owner, draft.reportId))
                assertEquals(DraftDeliveryState.RETRY_WAIT, pending.state)
                assertEquals(claim.stateVersion, pending.stateVersion)
                assertNull(pending.cloudReceivedAt)
                assertReviewState(DraftDeliveryState.RETRY_WAIT)
                compose.onNodeWithTag(stateTag(DraftDeliveryState.RECEIVED)).assertDoesNotExist()
                capture("review-waiting-after-rollback")
            } finally {
                sqlite.execSQL("DROP TRIGGER reject_live_receipt")
            }

            queue.finish(owner, claim, DeliveryAttemptResult.Accepted(receipt))
            val received = checkNotNull(queue.read(owner, draft.reportId))
            assertEquals(lock.queueId, received.queueId)
            assertEquals(receipt, received.cloudReceivedAt)
            assertReviewState(DraftDeliveryState.RECEIVED)
            compose.onNodeWithTag("review-report-id").assertTextEquals(draft.reportId.toString())
            compose.onNodeWithTag("submit-draft").assertDoesNotExist()
            capture("review-received")

            compose.onNodeWithTag("back").performClick()
            assertListState(draft.reportId, DraftDeliveryState.RECEIVED)

            val listDraft = createReport(drafts, "Listassa seurattava raportti")
            outbox.queue(listDraft)
            elapsed += 7_000
            val listClaim = checkNotNull(queue.claim(owner, listDraft.reportId))
            assertListState(listDraft.reportId, DraftDeliveryState.RETRY_WAIT)
            queue.finish(owner, listClaim, DeliveryAttemptResult.Accepted(receipt))
            assertListState(listDraft.reportId, DraftDeliveryState.RECEIVED)
            capture("list-received")
        }
    }

    @Test
    fun visibleLockedReviewShowsSignInAfterAuthenticationFailure() = withDatabase { database ->
        val drafts = WorkReportDrafts(owner, RoomDraftStore(database))
        val queue = queue(database)
        val outbox = WorkReportOutbox(owner, queue)
        val draft = createReport(drafts, "Synteettinen toimistoviesti")
        assertEquals(DraftDeliveryState.QUEUED, (outbox.queue(draft) as SubmitDraftResult.Locked).state)
        val claim = checkNotNull(queue.claim(owner, draft.reportId))
        withScreen(drafts, outbox) {
            assertListState(draft.reportId, DraftDeliveryState.RETRY_WAIT)
            openLockedReview(draft.reportId)
            assertReviewState(DraftDeliveryState.RETRY_WAIT)
            compose.onNodeWithTag("delivery-action").assertDoesNotExist()

            capture("review-waiting-before-401")

            val transport = EmulatorWorkReportTransport(owner.uid, "synthetic-token", "s".repeat(43), ::UnauthorizedResponse)
            val rejected = transport.send(owner, draft.reportId, claim.body)
            assertEquals(DeliveryAttemptResult.ActionRequired(DeliveryFailure.AUTHENTICATION), rejected)
            queue.finish(owner, claim, rejected)
            val guidance = context.getString(R.string.delivery_action_sign_in)
            assertEquals(DeliveryFailure.AUTHENTICATION, queue.read(owner, draft.reportId)?.failure)
            assertReviewState(DraftDeliveryState.ACTION_REQUIRED)
            compose.onNodeWithTag("delivery-action").assertTextEquals(guidance).assertIsDisplayed()
            compose.onNodeWithTag("submit-draft").assertDoesNotExist()
            capture("review-sign-in")

            compose.onNodeWithTag("back").performClick()
            assertListState(draft.reportId, DraftDeliveryState.ACTION_REQUIRED)
            val scopedGuidance = hasTestTag("delivery-action") and hasText(guidance) and inReportRow(draft.reportId)
            awaitDisplayed(scopedGuidance)
        }
    }

    @Test
    fun manualReadsWhileObservationFailsShowSignInAndLiveUpdatesResume() = withDatabase { database ->
        val room = RoomDraftStore(database)
        val observationFails = AtomicBoolean(false)
        val successfulReads = AtomicInteger()
        val firstObservationFailure = CountDownLatch(1)
        val repeatedFailures = CountDownLatch(3)
        val store = object : DraftStore by room {
            override fun observeList(binding: VerifiedDraftBinding): Flow<List<DraftListItem>> =
                room.observeList(binding).onEach {
                    if (observationFails.get()) {
                        firstObservationFailure.countDown()
                        repeatedFailures.countDown()
                        throw IOException("Synthetic draft list observation failure")
                    }
                    successfulReads.incrementAndGet()
                }
        }

        var elapsed = 0L
        val drafts = WorkReportDrafts(owner, store)
        val outboxQueue = queue(database) { elapsed }
        val outbox = WorkReportOutbox(owner, outboxQueue)
        val otherOwnDraft = createReport(drafts, "Toinen oma luonnos")
        val report = createReport(drafts, "Seurattava synteettinen raportti")
        val initialLock = outbox.queue(report) as SubmitDraftResult.Locked
        val firstClaim = checkNotNull(outboxQueue.claim(owner, report.reportId))
        val foreignBinding = owner.copy(uid = "worker-b")
        val foreign = createReport(WorkReportDrafts(foreignBinding, room), "Toisen tilin raportti")
        val guidance = context.getString(R.string.delivery_action_sign_in)

        withScreen(drafts, outbox) {
            assertListState(report.reportId, DraftDeliveryState.RETRY_WAIT)
            compose.waitUntil(10_000) { successfulReads.get() > 0 }
            openLockedReview(report.reportId)
            assertReviewState(DraftDeliveryState.RETRY_WAIT)

            capture("p2-waiting-review")
            observationFails.set(true)
            val changedTitle = "Päivitetty oma luonnos"
            checkNotNull(drafts.save(otherOwnDraft.reportId, otherOwnDraft.revision, otherOwnDraft.content.copy(title = changedTitle)))
            assertTrue("The active Room observation must fail", firstObservationFailure.await(10, TimeUnit.SECONDS))
            assertFalse("The observer must wait between failed reads", repeatedFailures.await(250, TimeUnit.MILLISECONDS))
            val healthyReadsBeforeManualNavigation = successfulReads.get()

            val transport = EmulatorWorkReportTransport(owner.uid, "synthetic-token", "s".repeat(43), ::UnauthorizedResponse)
            val rejected = transport.send(owner, report.reportId, firstClaim.body)
            assertEquals(DeliveryAttemptResult.ActionRequired(DeliveryFailure.AUTHENTICATION), rejected)
            outboxQueue.finish(owner, firstClaim, rejected)
            WorkReportOutbox(foreignBinding, outboxQueue).queue(foreign)
            assertEquals(DeliveryFailure.AUTHENTICATION, outboxQueue.read(owner, report.reportId)?.failure)
            assertReviewState(DraftDeliveryState.RETRY_WAIT)
            compose.onNodeWithTag("delivery-action").assertDoesNotExist()

            compose.onNodeWithTag("back").performClick()
            assertListState(report.reportId, DraftDeliveryState.ACTION_REQUIRED)
            awaitDisplayed(hasTestTag("delivery-action") and hasText(guidance) and inReportRow(report.reportId))
            awaitDisplayed(hasText(changedTitle) and inReportRow(otherOwnDraft.reportId))
            compose.onNodeWithTag(rowTag(foreign.reportId)).assertDoesNotExist()
            capture("p2-sign-in-list")

            openLockedReview(report.reportId)
            assertReviewState(DraftDeliveryState.ACTION_REQUIRED)
            compose.onNodeWithTag("delivery-action").assertTextEquals(guidance).assertIsDisplayed()
            assertEquals(healthyReadsBeforeManualNavigation, successfulReads.get())
            capture("p2-sign-in-review")

            observationFails.set(false)
            compose.waitUntil(10_000) { successfulReads.get() > healthyReadsBeforeManualNavigation }
            outboxQueue.releaseAuthenticationBlocks(owner)
            assertReviewState(DraftDeliveryState.QUEUED)
            compose.onNodeWithTag("delivery-action").assertDoesNotExist()

            elapsed += 7_000
            val nextClaim = checkNotNull(outboxQueue.claim(owner, report.reportId))
            assertEquals(initialLock.queueId, nextClaim.queueId)
            outboxQueue.finish(owner, nextClaim, DeliveryAttemptResult.Accepted(receipt))
            assertReviewState(DraftDeliveryState.RECEIVED)
            compose.onNodeWithTag("review-report-id").assertTextEquals(report.reportId.toString())
            capture("p2-received-review")
        }
    }

    @Test
    fun queuedUpdatesKeepUnfinishedEditorAndForeignReportsSeparate() = withDatabase { database ->
        var elapsed = 0L
        val store = RoomDraftStore(database)
        val drafts = WorkReportDrafts(owner, store)
        val queue = queue(database) { elapsed }
        val outbox = WorkReportOutbox(owner, queue)
        val editable = createReport(drafts, "Tallennettu luonnos")
        val ownReport = createReport(drafts, "Oman tilin toimitus")
        outbox.queue(ownReport)
        val ownClaim = checkNotNull(queue.claim(owner, ownReport.reportId))
        val foreign = listOf(owner.copy(uid = "worker-b"), owner.copy(cloudCompanyId = "company-b")).map { binding ->
            binding to createReport(WorkReportDrafts(binding, store), "Toisen sidonnan raportti")
        }
        withScreen(drafts, outbox) { model ->
            assertListState(ownReport.reportId, DraftDeliveryState.RETRY_WAIT)
            foreign.forEach { (_, draft) -> compose.onNodeWithTag(rowTag(draft.reportId)).assertDoesNotExist() }
            compose.onNodeWithTag(rowTag(editable.reportId)).performClick()
            awaitDisplayed(hasTestTag("report-title"))
            val newTitle = "Keskeneräinen paikallinen muutos"
            val sqlite = database.openHelper.writableDatabase
            sqlite.execSQL("""
                CREATE TRIGGER reject_live_editor_save BEFORE UPDATE ON drafts
                WHEN OLD.reportId = '${editable.reportId}'
                BEGIN SELECT RAISE(ABORT, 'synthetic draft write rejection'); END
            """.trimIndent())
            try {
                compose.onNodeWithTag("report-title").performTextReplacement(newTitle)
                awaitDisplayed(hasTestTag("save-status-failed"))
                assertEquals(editable, drafts.open(editable.reportId))

                for ((binding, draft) in foreign) {
                    WorkReportOutbox(binding, queue).queue(draft)
                    elapsed += 7_000
                    val claim = checkNotNull(queue.claim(binding, draft.reportId))
                    queue.finish(binding, claim, DeliveryAttemptResult.Accepted(receipt))
                }
                queue.finish(owner, ownClaim, DeliveryAttemptResult.Accepted(receipt))
                compose.waitUntil(10_000) {
                    compose.runOnIdle {
                        model.items.any {
                            it.reportId == ownReport.reportId && it.deliveryState == DraftDeliveryState.RECEIVED
                        }
                    }
                }
                compose.runOnIdle {
                    assertEquals(setOf(editable.reportId, ownReport.reportId), model.items.map { it.reportId }.toSet())
                    assertEquals(editable.reportId, model.reportId)
                    assertEquals(DraftPage.EDIT, model.page)
                }
                compose.onNodeWithTag("report-title").assertTextContains(newTitle).assertIsDisplayed()
                compose.onNodeWithTag("save-status-failed").assertIsDisplayed()
                assertEquals(editable, drafts.open(editable.reportId))
            } finally {
                sqlite.execSQL("DROP TRIGGER reject_live_editor_save")
            }
            compose.onNodeWithTag("retry-save").performClick()
            awaitDisplayed(hasTestTag("save-status-saved"))
            assertEquals(newTitle, drafts.open(editable.reportId)?.content?.title)

            compose.onNodeWithTag("back").performClick()
            assertListState(ownReport.reportId, DraftDeliveryState.RECEIVED)
            foreign.forEach { (_, draft) -> compose.onNodeWithTag(rowTag(draft.reportId)).assertDoesNotExist() }
        }
    }

    private fun queue(database: DraftDatabase, elapsed: () -> Long = { 0L }) =
        RoomWorkReportQueue(database, OutboxClock { OutboxClockReading("live-tablet-test", elapsed()) })

    private fun createReport(drafts: WorkReportDrafts, title: String): StoredDraft {
        val draft = drafts.create()
        val content = DraftContent(
            title = title,
            site = DraftSite(name = "Synteettinen testikohde"),
            officeMessage = "Paikallinen synteettinen viesti toimistolle.",
        )
        return checkNotNull(drafts.save(draft.reportId, draft.revision, content))
    }

    private fun openLockedReview(reportId: UUID) {
        compose.onNodeWithTag(rowTag(reportId)).performClick()
        awaitDisplayed(hasTestTag("review-report-id") and hasText(reportId.toString()))
    }

    private fun assertListState(reportId: UUID, state: DraftDeliveryState) {
        awaitDisplayed(hasTestTag(stateTag(state)) and inReportRow(reportId))
    }

    private fun assertReviewState(state: DraftDeliveryState) {
        compose.onNodeWithTag("review-scroll").assertIsDisplayed()
        awaitDisplayed(hasTestTag(stateTag(state)))
    }

    private fun rowTag(id: UUID) = "draft-row-$id"

    private fun stateTag(state: DraftDeliveryState) = "delivery-state-${state.storedValue}"

    private fun inReportRow(id: UUID) = hasAnyAncestor(hasTestTag(rowTag(id)))

    private fun awaitDisplayed(matcher: SemanticsMatcher) {
        compose.waitUntil(10_000) { compose.onAllNodes(matcher, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(matcher, useUnmergedTree = true).assertIsDisplayed()
    }

    private fun capture(name: String) {
        compose.waitForIdle()
        val bitmap = checkNotNull(instrumentation.uiAutomation.takeScreenshot())
        try {
            val directory = File(context.filesDir, "wr02-live-delivery-evidence")
            check(directory.mkdirs() || directory.isDirectory)
            File(directory, "$name.png").outputStream().use { output ->
                check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, output))
            }
        } finally {
            bitmap.recycle()
        }
    }

    private fun withScreen(
        drafts: WorkReportDrafts,
        outbox: WorkReportOutbox,
        test: (DraftViewModel) -> Unit,
    ) {
        ActivityScenario.launch(OfflineExperimentActivity::class.java).use { scenario ->
            lateinit var model: DraftViewModel
            scenario.onActivity { activity ->
                activity.setContent {
                    val screenModel = viewModel(key = "live-delivery-test") { DraftViewModel(drafts, outbox) }
                    SideEffect { model = screenModel }
                    WorkReportsScreen(screenModel)
                }
            }
            awaitDisplayed(hasTestTag("draft-list"))
            test(compose.runOnIdle { model })
        }
    }

    private fun withDatabase(test: (DraftDatabase) -> Unit) {
        val database = Room.inMemoryDatabaseBuilder(context, DraftDatabase::class.java).build()
        try {
            test(database)
        } finally {
            database.close()
        }
    }
    private class UnauthorizedResponse(url: URL) : HttpURLConnection(url) {
        private val body = """{"responseVersion":1,"error":{"code":"unauthorized","message":"Synthetic rejection"}}"""
            .toByteArray()

        override fun connect() = Unit
        override fun disconnect() = Unit
        override fun usingProxy() = false
        override fun getResponseCode() = 401
        override fun getErrorStream() = ByteArrayInputStream(body)
        override fun getOutputStream() = ByteArrayOutputStream()
        override fun getHeaderFields(): Map<String, List<String>> = mapOf(
            "Content-Type" to listOf("application/json"),
            "Cache-Control" to listOf("no-store"),
        )
    }

}
