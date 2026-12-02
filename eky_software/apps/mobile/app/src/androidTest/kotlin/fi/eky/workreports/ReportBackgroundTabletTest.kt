package fi.eky.workreports

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.os.Bundle
import android.os.SystemClock
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.room.Room
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.work.WorkInfo
import androidx.work.WorkManager
import fi.eky.workreports.application.DeliveryAttemptResult
import fi.eky.workreports.application.DeliveryFailure
import fi.eky.workreports.application.DraftDeliveryState
import fi.eky.workreports.application.OutboxReport
import fi.eky.workreports.application.SubmitDraftResult
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportDrafts
import fi.eky.workreports.application.WorkReportOutbox
import fi.eky.workreports.background.EmulatorDeliverySessions
import fi.eky.workreports.background.ReportDeliveryScheduler
import fi.eky.workreports.data.local.DraftDatabase
import fi.eky.workreports.data.local.OutboxClock
import fi.eky.workreports.data.local.OutboxClockReading
import fi.eky.workreports.data.local.RoomDraftStore
import fi.eky.workreports.data.local.RoomWorkReportQueue
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.TimeUnit

class ReportBackgroundTabletTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext.applicationContext

    @get:Rule
    val compose = createEmptyComposeRule()

    @Test
    fun activateEmulatorSession() {
        val binding = activateFromFixture("wr01-relay-identity.json")
        check(EmulatorDeliverySessions.current(context)?.binding == binding)
        ReportDeliveryScheduler(context).reconcile(binding, replace = true)
    }

    @Test
    fun queueBathroomForBackgroundDelivery() = queueForBackgroundDelivery("bathroom")

    @Test
    fun queueMessageForBackgroundDelivery() = queueForBackgroundDelivery("message")

    private fun queueForBackgroundDelivery(fixture: String) {
        val connectivity = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        assertNull("The report must be locked without a default network", connectivity.activeNetwork)
        val binding = currentBinding()
        usingDatabase(DraftDatabase.open(context)) { database ->
            val drafts = WorkReportDrafts(binding, RoomDraftStore(database))
            val queue = RoomWorkReportQueue(database, OutboxClock.android(context))
            val draft = drafts.create()
            checkNotNull(drafts.save(draft.reportId, draft.revision, instrumentation.workReportFixture(fixture)))
            val intent = Intent(context, OfflineExperimentActivity::class.java)
                .putExtra(OfflineExperimentActivity.BACKGROUND_SESSION, true)
            ActivityScenario.launch<OfflineExperimentActivity>(intent).use {
                awaitNode("draft-row-${draft.reportId}").performClick()
                awaitNode("editor-scroll").performScrollToNode(hasTestTag("review-draft"))
                compose.onNodeWithTag("review-draft").performClick()
                awaitNode("review-scroll").performScrollToNode(hasTestTag("submit-draft"))
                compose.onNodeWithTag("submit-draft").performClick()
                awaitNode("delivery-state-queued").assertIsDisplayed()
            }
            val queued = checkNotNull(queue.read(binding, draft.reportId))
            val scheduled = awaitScheduledOffline(queued.queueId)
            if (fixture == "bathroom") {
                // A verified session may replace this unique job while its predecessor is still unfinished.
                ReportDeliveryScheduler(context).reconcile(binding, replace = true)
                awaitScheduledOffline(queued.queueId, replaces = scheduled.id)
            }
            assertEquals(DraftDeliveryState.QUEUED, queued.state)
            assertEquals(0, queued.attempts)
            assertNull(queued.cloudReceivedAt)
            assertEquals(draft.reportId, queued.reportId)
            assertNull("The offline phase must finish without a default network", connectivity.activeNetwork)
            publish(
                "wr02ReportId" to queued.reportId.toString(),
                "wr02QueueId" to queued.queueId.toString(),
                "wr02BodySha256" to sha256(queued.body),
            )
        }
    }

    @Test
    fun assertPendingBackgroundDelivery() {
        observeBackgroundReport { queue, binding, reportId ->
            val pending = awaitReport(queue, binding, reportId, 10_000) { it.stateVersion >= 2 }
            assertEquals(DraftDeliveryState.RETRY_WAIT, pending.state)
            assertEquals(1, pending.attempts)
            assertNull(pending.cloudReceivedAt)
            pending
        }
    }

    @Test
    fun assertBackgroundDeliveryAfterRestart() {
        val received = observeBackgroundReport { queue, binding, reportId ->
            val stored = awaitReport(queue, binding, reportId, 90_000) {
                it.state == DraftDeliveryState.RECEIVED || it.state == DraftDeliveryState.ACTION_REQUIRED
            }
            assertEquals(DraftDeliveryState.RECEIVED, stored.state)
            assertEquals(2, stored.attempts)
            assertNull(stored.failure)
            assertEquals(argument("wr02OriginalReceivedAt"), stored.cloudReceivedAt)
            stored
        }
        publish(
            "wr02ReceivedAt" to checkNotNull(received.cloudReceivedAt),
            "wr02DeliveryAttempts" to received.attempts.toString(),
        )
    }

    @Test
    fun assertAuthenticationBlockedAfterBackgroundAttempt() {
        observeBackgroundReport { queue, binding, reportId ->
            val blocked = awaitReport(queue, binding, reportId, 30_000) { it.state == DraftDeliveryState.ACTION_REQUIRED }
            assertEquals(DraftDeliveryState.ACTION_REQUIRED, blocked.state)
            assertEquals(DeliveryFailure.AUTHENTICATION, blocked.failure)
            assertEquals(1, blocked.attempts)
            assertNull(blocked.cloudReceivedAt)
            assertTrue(queue.hasIdentityBlock(binding))
            blocked
        }
    }

    @Test
    fun assertSessionReplacementFencesOldIdentity() {
        val previous = checkNotNull(EmulatorDeliverySessions.current(context))
        try {
            val binding = activateFromFixture("wr02-other-relay-identity.json")
            val current = checkNotNull(EmulatorDeliverySessions.current(context))
            check(previous.binding.uid != binding.uid) { "The replacement must use a different worker" }
            check(previous.binding.cloudCompanyId == binding.cloudCompanyId) {
                "The replacement must exercise worker isolation inside the same company"
            }
            check(current.binding == binding)
            assertNull(previous.guard.whenCurrent<Unit> { throw AssertionError("Replaced session was allowed to act") })
            assertEquals(true, current.guard.whenCurrent { true })

            EmulatorDeliverySessions.clear(context)
            assertNull(EmulatorDeliverySessions.current(context))
            assertNull(current.guard.whenCurrent<Unit> { throw AssertionError("Signed-out session was allowed to act") })
        } finally {
            EmulatorDeliverySessions.clear(context)
        }
    }

    @Test
    fun identityBlockDoesNotDispatchOtherReportsForThatBinding() {
        val database = Room.inMemoryDatabaseBuilder(context, DraftDatabase::class.java).build()
        usingDatabase(database) {
            var elapsed = 0L
            val queue = RoomWorkReportQueue(database, OutboxClock { OutboxClockReading("test-boot", elapsed) })
            val owner = VerifiedDraftBinding("synthetic", "synthetic-test", "worker-a", "company-a")
            val otherWorker = owner.copy(uid = "worker-b")
            val otherCompany = owner.copy(cloudCompanyId = "company-b")
            val ownerDrafts = WorkReportDrafts(owner, RoomDraftStore(database))
            val ownerOutbox = WorkReportOutbox(owner, queue)
            val blocked = queueFixture(ownerDrafts, ownerOutbox, "message")
            val waiting = queueFixture(ownerDrafts, ownerOutbox, "bathroom")
            val waitingBeforeBlock = checkNotNull(queue.read(owner, waiting.reportId))
            val foreign = queueFixture(
                WorkReportDrafts(otherWorker, RoomDraftStore(database)), WorkReportOutbox(otherWorker, queue), "message",
            )
            assertNull(queue.reportIdForQueue(otherWorker, waiting.queueId))
            assertNull(queue.reportIdForQueue(otherCompany, waiting.queueId))
            assertEquals(waiting.reportId, queue.reportIdForQueue(owner, waiting.queueId))

            val rejected = checkNotNull(ownerOutbox.deliver(blocked.reportId) { _, _, _ ->
                DeliveryAttemptResult.ActionRequired(DeliveryFailure.AUTHENTICATION)
            })
            assertEquals(DraftDeliveryState.ACTION_REQUIRED, rejected.state)
            assertEquals(DeliveryFailure.AUTHENTICATION, rejected.failure)
            assertNull(rejected.cloudReceivedAt)
            assertTrue(queue.hasIdentityBlock(owner))
            assertFalse(queue.hasIdentityBlock(otherWorker))
            assertFalse(queue.hasIdentityBlock(otherCompany))

            elapsed += 7_000
            val paused = checkNotNull(ownerOutbox.deliver(waiting.reportId) { _, _, _ ->
                throw AssertionError("Paused identity sent another report")
            })
            assertEquals(DraftDeliveryState.QUEUED, paused.state)
            assertEquals(0, paused.attempts)
            assertArrayEquals(waitingBeforeBlock.body, paused.body)
            val otherReceived = WorkReportOutbox(otherWorker, queue).deliver(foreign.reportId) { _, _, _ ->
                DeliveryAttemptResult.Accepted("2026-01-01T12:00:00.000Z")
            }
            assertEquals(DraftDeliveryState.RECEIVED, otherReceived?.state)

            queue.releaseAuthenticationBlocks(otherWorker)
            assertTrue(queue.hasIdentityBlock(owner))
            queue.releaseAuthenticationBlocks(owner)
            assertFalse(queue.hasIdentityBlock(owner))
            assertEquals(setOf(blocked.queueId, waiting.queueId), queue.pendingQueueIds(owner).toSet())
            elapsed += 35_000
            val recovered = checkNotNull(ownerOutbox.deliver(waiting.reportId) { _, _, body ->
                assertArrayEquals(waitingBeforeBlock.body, body)
                DeliveryAttemptResult.Accepted("2026-01-01T12:00:35.000Z")
            })
            assertEquals(DraftDeliveryState.RECEIVED, recovered.state)
            assertEquals(waiting.queueId, recovered.queueId)
        }
    }

    private inline fun <T> usingDatabase(database: DraftDatabase, action: (DraftDatabase) -> T): T {
        try {
            return action(database)
        } finally {
            database.close()
        }
    }

    private fun activateFromFixture(name: String): VerifiedDraftBinding {
        val file = File(context.filesDir, name)
        try {
            val fixture = runCatching { JSONObject(file.readText()) }.getOrNull()
                ?: error("The private synthetic identity fixture could not be read")
            return EmulatorDeliverySessions.activate(
                context, fixture.optString("uid"), fixture.optString("token"), fixture.optString("appProof"),
            )
        } finally {
            check(file.delete() || !file.exists()) { "The private synthetic identity fixture was not removed" }
        }
    }

    private fun currentBinding() =
        checkNotNull(EmulatorDeliverySessions.current(context)) { "Synthetic delivery session is missing" }.binding

    private fun awaitNode(tag: String) = compose.onNodeWithTag(tag).also {
        compose.waitUntil(10_000) { compose.onAllNodes(hasTestTag(tag)).fetchSemanticsNodes().isNotEmpty() }
    }

    private fun awaitScheduledOffline(queueId: UUID, replaces: UUID? = null): WorkInfo {
        val manager = WorkManager.getInstance(context)
        val workName = ReportDeliveryScheduler.workName(queueId)
        val deadline = SystemClock.elapsedRealtime() + 8_000
        do {
            val active = manager.getWorkInfosForUniqueWork(workName).get(3, TimeUnit.SECONDS)
                .filterNot { it.state.isFinished }
            val current = active.singleOrNull()
            if (current != null && current.id != replaces) {
                assertEquals(WorkInfo.State.ENQUEUED, current.state)
                return current
            }
            SystemClock.sleep(100)
        } while (SystemClock.elapsedRealtime() < deadline)
        error("The unique offline WorkManager job was not scheduled")
    }

    private fun queueFixture(
        drafts: WorkReportDrafts,
        outbox: WorkReportOutbox,
        name: String,
    ): SubmitDraftResult.Locked {
        val created = drafts.create()
        val content = instrumentation.workReportFixture(name)
        val draft = checkNotNull(drafts.save(created.reportId, created.revision, content))
        return outbox.queue(draft) as SubmitDraftResult.Locked
    }

    private fun observeBackgroundReport(
        inspect: (RoomWorkReportQueue, VerifiedDraftBinding, UUID) -> OutboxReport,
    ): OutboxReport {
        val binding = currentBinding()
        val reportId = UUID.fromString(argument("wr02ReportId"))
        usingDatabase(DraftDatabase.open(context)) { database ->
            val queue = RoomWorkReportQueue(database, OutboxClock.android(context))
            val row = inspect(queue, binding, reportId)
            assertEquals(reportId, row.reportId)
            assertEquals(UUID.fromString(argument("wr02QueueId")), row.queueId)
            assertEquals(argument("wr02BodySha256"), sha256(row.body))
            val drafts = WorkReportDrafts(binding, RoomDraftStore(database))
            val draft = checkNotNull(drafts.open(reportId))
            val fixture = InstrumentationRegistry.getArguments().getString("wr02Fixture") ?: "bathroom"
            assertEquals(instrumentation.workReportFixture(fixture), draft.content)
            assertEquals(row.state, draft.deliveryState)
            assertEquals(row.state, drafts.list().single { it.reportId == reportId }.deliveryState)
            return row
        }
    }

    private fun awaitReport(
        queue: RoomWorkReportQueue,
        binding: VerifiedDraftBinding,
        reportId: UUID,
        timeoutMillis: Long,
        ready: (OutboxReport) -> Boolean,
    ): OutboxReport {
        val deadline = SystemClock.elapsedRealtime() + timeoutMillis
        var row = checkNotNull(queue.read(binding, reportId))
        while (!ready(row) && SystemClock.elapsedRealtime() < deadline) {
            SystemClock.sleep(250)
            row = checkNotNull(queue.read(binding, reportId))
        }
        return row
    }

    private fun argument(name: String): String =
        checkNotNull(InstrumentationRegistry.getArguments().getString(name)) { "Missing $name" }

    private fun publish(vararg values: Pair<String, String>) =
        instrumentation.sendStatus(0, Bundle().apply { values.forEach { (key, value) -> putString(key, value) } })

    private fun sha256(body: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(body).joinToString("") { "%02x".format(it) }
}
