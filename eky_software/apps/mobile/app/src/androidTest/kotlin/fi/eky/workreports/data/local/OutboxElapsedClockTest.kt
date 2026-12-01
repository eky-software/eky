package fi.eky.workreports.data.local

import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import fi.eky.workreports.application.DeliveryAttemptResult
import fi.eky.workreports.application.DraftDeliveryState
import fi.eky.workreports.application.SubmitDraftResult
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportDrafts
import fi.eky.workreports.application.WorkReportOutbox
import fi.eky.workreports.domain.DraftContent
import fi.eky.workreports.domain.DraftSite
import java.util.UUID
import org.junit.Assert.assertEquals
import org.junit.Test

class OutboxElapsedClockTest {
    private val worker = VerifiedDraftBinding("test-env", "test-project", "worker-a", "company-a")
    private val coworker = worker.copy(uid = "worker-b")
    private val otherCompany = worker.copy(cloudCompanyId = "company-b")
    private val accepted = DeliveryAttemptResult.Accepted("2026-11-25T10:20:30.123456Z")
    private val context = InstrumentationRegistry.getInstrumentation().targetContext

    @Test
    fun wallChangesAndProcessReopenDoNotChangeTheSevenSecondPostInterval() = withDatabase { open ->
        val clock = TestClock()
        lateinit var second: UUID
        open { db ->
            val sender = outbox(db, worker, clock)
            val first = queue(db, worker, sender)
            second = queue(db, otherCompany, outbox(db, otherCompany, clock))
            assertEquals(DraftDeliveryState.RECEIVED, sender.deliver(first) { _, _, _ -> accepted }?.state)
            clock.moveWall(days = 400)
            assertBlocked(outbox(db, otherCompany, clock), second, 0)
        }
        open { db ->
            val other = outbox(db, otherCompany, clock)
            clock.pass(6_999)
            clock.moveWall(days = -800)
            assertBlocked(other, second, 0)
            clock.pass(1)
            assertEquals(DraftDeliveryState.RECEIVED, other.deliver(second) { _, _, _ -> accepted }?.state)
        }
    }

    @Test
    fun reportBackoffIsIndependentOfWallTimeAndOfAnotherReport() = withDatabase { open ->
        val clock = TestClock()
        lateinit var first: UUID
        open { db ->
            val sender = outbox(db, worker, clock)
            first = queue(db, worker, sender)
            assertEquals(DraftDeliveryState.RETRY_WAIT,
                sender.deliver(first) { _, _, _ -> DeliveryAttemptResult.Retry() }?.state)
            val second = queue(db, worker, sender)
            clock.pass(7_000)
            clock.moveWall(days = 400)
            assertBlocked(sender, first, 1)
            assertEquals(DraftDeliveryState.RECEIVED, sender.deliver(second) { _, _, _ -> accepted }?.state)
        }
        open { db ->
            val sender = outbox(db, worker, clock)
            clock.pass(22_999)
            clock.moveWall(days = -800)
            assertBlocked(sender, first, 1)
            clock.pass(1)
            assertEquals(DraftDeliveryState.RECEIVED, sender.deliver(first) { _, _, _ -> accepted }?.state)
        }
    }

    @Test
    fun retryAfterAppliesToAnotherUidAfterProcessReopenAndBootChange() = withDatabase { open ->
        val clock = TestClock()
        lateinit var first: UUID
        lateinit var second: UUID
        open { db ->
            val sender = outbox(db, worker, clock)
            first = queue(db, worker, sender)
            val otherUid = outbox(db, coworker, clock)
            second = queue(db, coworker, otherUid)
            assertEquals(DraftDeliveryState.RETRY_WAIT,
                sender.deliver(first) { _, _, _ -> DeliveryAttemptResult.Retry(retryAfterSeconds = 120) }?.state)
            clock.moveWall(days = 400)
            assertBlocked(otherUid, second, 0)

            clock.pass(7_000)
            val outsider = outbox(db, otherCompany, clock)
            val third = queue(db, otherCompany, outsider)
            assertEquals(DraftDeliveryState.RECEIVED, outsider.deliver(third) { _, _, _ -> accepted }?.state)
        }
        open { db ->
            clock.pass(33_000)
            clock.moveWall(days = -800)
            assertBlocked(outbox(db, worker, clock), first, 1)
            assertBlocked(outbox(db, coworker, clock), second, 0)
        }
        clock.reboot()
        clock.moveWall(days = 200)
        open { db ->
            val sender = outbox(db, worker, clock)
            val otherUid = outbox(db, coworker, clock)
            assertBlocked(otherUid, second, 0)
            clock.pass(79_999)
            assertBlocked(sender, first, 1)
            assertBlocked(otherUid, second, 0)
            clock.pass(1)
            assertEquals(DraftDeliveryState.RECEIVED, otherUid.deliver(second) { _, _, _ -> accepted }?.state)
            assertBlocked(sender, first, 1)
            clock.pass(7_000)
            assertEquals(DraftDeliveryState.RECEIVED, sender.deliver(first) { _, _, _ -> accepted }?.state)
        }
    }

    @Test
    fun legacyWallDeadlinesRebaseConservativelyWithoutChangingTheReceipt() = withDatabase { open ->
        val clock = TestClock()
        open { db ->
            val sender = outbox(db, worker, clock)
            val first = queue(db, worker, sender)
            val otherUid = outbox(db, coworker, clock)
            val second = queue(db, coworker, otherUid)
            val dao = db.outbox()
            val row = checkNotNull(dao.find(first.toString()))
            dao.update(row.copy(
                state = DraftDeliveryState.RECEIVED.storedValue,
                lastAttemptAt = clock.wallMillis,
                companyWaitUntil = clock.wallMillis + 120_000,
                cloudReceivedAt = accepted.cloudReceivedAt,
            ))

            clock.moveWall(days = 400)
            assertBlocked(otherUid, second, 0)
            clock.pass(86_399_999)
            assertBlocked(otherUid, second, 0)
            clock.pass(1)
            assertEquals(DraftDeliveryState.RECEIVED, otherUid.deliver(second) { _, _, _ -> accepted }?.state)
            val migrated = checkNotNull(dao.find(first.toString()))
            assertEquals(row.queueId, migrated.queueId)
            assertEquals(accepted.cloudReceivedAt, migrated.cloudReceivedAt)
        }
    }

    private fun withDatabase(test: (open: ((DraftDatabase) -> Unit) -> Unit) -> Unit) {
        val name = "wr01-clock-${UUID.randomUUID()}.db"
        try {
            test { block ->
                val database = Room.databaseBuilder(context, DraftDatabase::class.java, name).build()
                try {
                    block(database)
                } finally {
                    database.close()
                }
            }
        } finally {
            context.deleteDatabase(name)
        }
    }

    private fun outbox(db: DraftDatabase, binding: VerifiedDraftBinding, clock: OutboxClock): WorkReportOutbox =
        WorkReportOutbox(binding, RoomWorkReportQueue(db, clock))

    private fun queue(db: DraftDatabase, binding: VerifiedDraftBinding, sender: WorkReportOutbox): UUID {
        val drafts = WorkReportDrafts(binding, RoomDraftStore(db))
        val created = drafts.create()
        val saved = checkNotNull(drafts.save(created.reportId, created.revision, DraftContent(
            title = "Synthetic timing check",
            site = DraftSite(name = "Synthetic site", address = "Synthetic address"),
            officeMessage = "Synthetic report",
        )))
        return (sender.queue(saved) as SubmitDraftResult.Locked).reportId
    }

    private fun assertBlocked(sender: WorkReportOutbox, reportId: UUID, attempts: Int) {
        assertEquals(attempts, sender.deliver(reportId) { _, _, _ -> error("POST started before its deadline") }?.attempts)
    }

    private class TestClock : OutboxClock {
        var wallMillis = 1_795_600_000_000L
            private set
        private var elapsedMillis = 42_000L
        private var epoch = 1

        override fun read() = OutboxClockReading("test-boot:$epoch", elapsedMillis)

        fun pass(millis: Long) {
            wallMillis += millis
            elapsedMillis += millis
        }

        fun moveWall(days: Int) {
            wallMillis += days * 86_400_000L
        }

        fun reboot() {
            epoch++
            elapsedMillis = 500L
        }
    }
}
