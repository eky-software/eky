package fi.eky.workreports

import android.database.sqlite.SQLiteConstraintException
import android.os.Bundle
import android.os.SystemClock
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import fi.eky.workreports.application.DeliveryAttemptResult
import fi.eky.workreports.application.DraftDeliveryState
import fi.eky.workreports.application.SubmitDraftResult
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportDrafts
import fi.eky.workreports.application.WorkReportOutbox
import fi.eky.workreports.data.local.DraftDatabase
import fi.eky.workreports.data.local.RoomDraftStore
import fi.eky.workreports.data.local.OutboxClock
import fi.eky.workreports.data.local.RoomWorkReportQueue
import fi.eky.workreports.data.remote.EmulatorWorkReportTransport
import org.json.JSONObject
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class ReportOutboxTabletTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val appContext = instrumentation.targetContext

    @Test
    fun failedQueueWriteRollsBackAndParallelSubmitsShareOneLock() {
        val database = Room.inMemoryDatabaseBuilder(appContext, DraftDatabase::class.java).build()
        try {
            val binding = VerifiedDraftBinding("test-env", "test-project", "test-worker", "test-company")
            val drafts = WorkReportDrafts(binding, RoomDraftStore(database))
            val store = RoomWorkReportQueue(database, OutboxClock.android(appContext))
            val outbox = WorkReportOutbox(binding, store)
            val created = drafts.create()
            assertEquals(SubmitDraftResult.Invalid, outbox.queue(created))
            val content = fixture("message")
            val draft = checkNotNull(drafts.save(created.reportId, created.revision, content))
            val latest = checkNotNull(drafts.save(draft.reportId, draft.revision, content.copy(title = "Uudempi")))
            assertEquals(SubmitDraftResult.Conflict, outbox.queue(draft))
            assertNull(store.read(binding, draft.reportId))

            val sqlite = database.openHelper.writableDatabase
            sqlite.execSQL("""
                CREATE TEMP TRIGGER reject_outbox_insert BEFORE INSERT ON report_outbox
                BEGIN SELECT RAISE(ABORT, 'synthetic disk rejection'); END
            """.trimIndent())
            assertThrows(SQLiteConstraintException::class.java) { outbox.queue(latest) }
            assertNull(store.read(binding, latest.reportId))
            assertEquals(latest, drafts.open(latest.reportId))
            sqlite.execSQL("DROP TRIGGER reject_outbox_insert")

            val executor = Executors.newFixedThreadPool(2)
            try {
                val start = CountDownLatch(1)
                val submissions = List(2) {
                    executor.submit(Callable {
                        check(start.await(10, TimeUnit.SECONDS))
                        outbox.queue(latest)
                    })
                }
                start.countDown()
                val first = submissions[0].get(10, TimeUnit.SECONDS)
                assertTrue(first is SubmitDraftResult.Locked)
                assertEquals(first, submissions[1].get(10, TimeUnit.SECONDS))
                val job = checkNotNull(store.read(binding, latest.reportId))
                assertEquals((first as SubmitDraftResult.Locked).queueId, job.queueId)
                assertEquals(DraftDeliveryState.QUEUED, drafts.open(latest.reportId)?.deliveryState)
                assertNull(drafts.save(latest.reportId, latest.revision, content))
                assertNull(store.read(binding.copy(uid = "another-worker"), latest.reportId))
                assertNull(store.read(binding.copy(cloudCompanyId = "another-company"), latest.reportId))
            } finally {
                executor.shutdownNow()
            }
        } finally {
            database.close()
        }
    }

    @Test
    fun previousOfflineDraftsSurviveTheOutboxMigration() {
        val binding = VerifiedDraftBinding(
            "offline-experiment", "synthetic-project", "synthetic-worker", "synthetic-company",
        )
        val database = DraftDatabase.open(appContext)
        try {
            val drafts = WorkReportDrafts(binding, RoomDraftStore(database))
            for (name in listOf("bathroom", "message")) {
                val fixture = fixture(name)
                val listed = drafts.list().single { it.title == fixture.title }
                assertNull(listed.deliveryState)
                val recovered = checkNotNull(drafts.open(listed.reportId))
                assertEquals(fixture.entries.size, recovered.content.entries.size)
                assertTrue(recovered.content.officeMessage.startsWith(fixture.officeMessage))
                assertNull(recovered.deliveryState)
            }
        } finally {
            database.close()
        }
    }

    @Test
    fun lockAndLoseRelayReceipt() {
        val transport = relayTransport()
        val binding = transport.verifyBinding()
        val database = DraftDatabase.open(appContext)
        try {
            val drafts = WorkReportDrafts(binding, RoomDraftStore(database))
            val store = RoomWorkReportQueue(database, OutboxClock.android(appContext))
            val outbox = WorkReportOutbox(binding, store)
            val created = drafts.create()
            val draft = checkNotNull(drafts.save(created.reportId, created.revision, fixture("bathroom")))
            val locked = outbox.queue(draft) as SubmitDraftResult.Locked
            assertEquals(DraftDeliveryState.QUEUED, locked.state)
            assertEquals(draft.reportId, locked.reportId)
            assertEquals(locked, outbox.queue(draft))
            val frozen = checkNotNull(store.read(binding, draft.reportId)).body
            val originalReceipt = arrayOfNulls<String>(1)

            assertThrows(LostRelayReceipt::class.java) {
                outbox.deliver(draft.reportId) { owner, reportId, body ->
                    assertEquals(binding, owner)
                    assertEquals(draft.reportId, reportId)
                    assertArrayEquals(frozen, body)
                    val result = transport.send(owner, reportId, body)
                    check(result is DeliveryAttemptResult.Accepted) { "Relay did not accept the first frozen report" }
                    originalReceipt[0] = result.cloudReceivedAt
                    throw LostRelayReceipt()
                }
            }
            val pending = checkNotNull(store.read(binding, draft.reportId))
            assertEquals(DraftDeliveryState.RETRY_WAIT, pending.state)
            assertEquals(1, pending.attempts)
            assertNull(pending.cloudReceivedAt)
            assertEquals(DraftDeliveryState.RETRY_WAIT, drafts.open(draft.reportId)?.deliveryState)
            publish("wr01ReportId", locked.reportId.toString())
            publish("wr01QueueId", locked.queueId.toString())
            publish("wr01OriginalReceivedAt", checkNotNull(originalReceipt[0]))
            publish("wr01FrozenSha256", sha256(frozen))
        } finally {
            database.close()
        }
    }

    @Test
    fun reopenAndReceiveOriginalReceipt() {
        val reportId = UUID.fromString(argument("wr01ReportId"))
        val queueId = UUID.fromString(argument("wr01QueueId"))
        val transport = relayTransport()
        val binding = transport.verifyBinding()
        val database = DraftDatabase.open(appContext)
        try {
            val drafts = WorkReportDrafts(binding, RoomDraftStore(database))
            val store = RoomWorkReportQueue(database, OutboxClock.android(appContext))
            val outbox = WorkReportOutbox(binding, store)
            val draft = checkNotNull(drafts.open(reportId))
            val pending = checkNotNull(store.read(binding, reportId))
            assertEquals(queueId, pending.queueId)
            assertEquals(DraftDeliveryState.RETRY_WAIT, pending.state)
            assertEquals(argument("wr01FrozenSha256"), sha256(pending.body))
            assertEquals(fixture("bathroom"), draft.content)
            assertNull(drafts.save(reportId, draft.revision, draft.content.copy(title = "Estettävä muutos")))
            assertNull(pending.cloudReceivedAt)

            val deadline = SystemClock.elapsedRealtime() + 31_000
            var received = checkNotNull(outbox.deliver(reportId, transport))
            while (received.attempts == 1 && SystemClock.elapsedRealtime() < deadline) {
                SystemClock.sleep(250)
                received = checkNotNull(outbox.deliver(reportId, transport))
            }
            assertEquals(queueId, received.queueId)
            assertEquals(DraftDeliveryState.RECEIVED, received.state)
            assertEquals(2, received.attempts)
            assertEquals(argument("wr01OriginalReceivedAt"), received.cloudReceivedAt)
            assertArrayEquals(pending.body, received.body)
            assertEquals(DraftDeliveryState.RECEIVED, drafts.open(reportId)?.deliveryState)
            assertEquals(DraftDeliveryState.RECEIVED, drafts.list().single { it.reportId == reportId }.deliveryState)
            assertEquals(SubmitDraftResult.Locked(queueId, reportId, DraftDeliveryState.RECEIVED), outbox.queue(draft))
            assertEquals(2, outbox.deliver(reportId) { _, _, _ -> error("Received work must not send again") }?.attempts)
            publish("wr01ReceivedAt", checkNotNull(received.cloudReceivedAt))
        } finally {
            database.close()
        }
    }

    @Test
    fun submitOfficeMessageAndReceiveReceipt() {
        val bathroomReportId = UUID.fromString(argument("wr01BathroomReportId"))
        val transport = relayTransport()
        val binding = transport.verifyBinding()
        val database = DraftDatabase.open(appContext)
        try {
            val drafts = WorkReportDrafts(binding, RoomDraftStore(database))
            val store = RoomWorkReportQueue(database, OutboxClock.android(appContext))
            val outbox = WorkReportOutbox(binding, store)
            val bathroom = checkNotNull(store.read(binding, bathroomReportId))
            assertEquals(DraftDeliveryState.RECEIVED, bathroom.state)

            val content = fixture("message")
            assertTrue(content.entries.isEmpty())
            assertTrue(content.officeMessage.isNotBlank())
            val created = drafts.create()
            val reportId = created.reportId
            assertTrue(reportId != bathroomReportId)
            val draft = checkNotNull(drafts.save(reportId, created.revision, content))
            val locked = outbox.queue(draft) as SubmitDraftResult.Locked
            assertEquals(reportId, locked.reportId)
            assertTrue(locked.queueId != bathroom.queueId)
            assertEquals(DraftDeliveryState.QUEUED, locked.state)

            val pending = checkNotNull(store.read(binding, reportId))
            assertEquals(locked.queueId, pending.queueId)
            assertEquals(0, pending.attempts)
            assertNull(pending.cloudReceivedAt)
            val frozen = JSONObject(pending.body.toString(Charsets.UTF_8))
            assertEquals(reportId.toString(), frozen.getString("reportId"))
            assertEquals(0, frozen.getJSONArray("entries").length())
            assertTrue(content.officeMessage == frozen.getString("officeMessage"))

            // The bathroom retry may still occupy the global seven-second POST interval.
            val deadline = SystemClock.elapsedRealtime() + 9_000
            var received = checkNotNull(outbox.deliver(reportId, transport))
            while (received.attempts == 0 && SystemClock.elapsedRealtime() < deadline) {
                SystemClock.sleep(250)
                received = checkNotNull(outbox.deliver(reportId, transport))
            }

            assertEquals(DraftDeliveryState.RECEIVED, received.state)
            assertEquals(1, received.attempts)
            assertEquals(reportId, received.reportId)
            assertEquals(locked.queueId, received.queueId)
            assertArrayEquals(pending.body, received.body)
            val opened = checkNotNull(drafts.open(reportId))
            assertTrue(content == opened.content)
            assertEquals(DraftDeliveryState.RECEIVED, opened.deliveryState)
            assertEquals(DraftDeliveryState.RECEIVED, drafts.list().single { it.reportId == reportId }.deliveryState)

            publish("wr01MessageReportId", received.reportId.toString())
            publish("wr01MessageQueueId", received.queueId.toString())
            publish("wr01MessageReceivedAt", checkNotNull(received.cloudReceivedAt))
            publish("wr01MessageFrozenSha256", sha256(received.body))
        } finally {
            database.close()
        }
    }

    private fun relayTransport(): EmulatorWorkReportTransport {
        val file = File(appContext.filesDir, "wr01-relay-identity.json")
        val fixture = JSONObject(file.readText())
        return EmulatorWorkReportTransport(
            fixture.getString("uid"),
            fixture.getString("token"),
            fixture.getString("appProof"),
        )
    }

    private fun fixture(name: String) = instrumentation.workReportFixture(name)

    private fun argument(name: String): String =
        checkNotNull(InstrumentationRegistry.getArguments().getString(name)) { "Missing $name" }

    private fun publish(key: String, value: String) =
        instrumentation.sendStatus(0, Bundle().apply { putString(key, value) })

    private fun sha256(body: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(body).joinToString("") { "%02x".format(it) }

    private class LostRelayReceipt : RuntimeException()
}
