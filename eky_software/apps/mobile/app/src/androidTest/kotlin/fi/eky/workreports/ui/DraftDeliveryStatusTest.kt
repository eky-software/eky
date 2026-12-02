package fi.eky.workreports.ui

import android.database.sqlite.SQLiteConstraintException
import android.os.SystemClock
import androidx.lifecycle.viewModelScope
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import fi.eky.workreports.application.DeliveryAttemptResult
import fi.eky.workreports.application.DeliveryFailure
import fi.eky.workreports.application.DraftDeliveryState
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
import fi.eky.workreports.domain.DraftContent
import fi.eky.workreports.domain.DraftSite
import kotlinx.coroutines.cancel
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import java.util.UUID

class DraftDeliveryStatusTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private val owner = VerifiedDraftBinding("test-env", "test-project", "test-worker", "test-company")
    private val receipt = "2026-11-25T10:20:30.123456Z"

    @Test
    fun roomBackedListAndReviewKeepActionReasonsAfterReopen() = withDatabase { open ->
        var elapsedMillis = 0L
        val clock = OutboxClock { OutboxClockReading("test-boot", elapsedMillis) }
        val reasons = listOf(
            DeliveryFailure.AUTHENTICATION, DeliveryFailure.ACCOUNT_UNAVAILABLE, DeliveryFailure.UNEXPECTED_RESPONSE,
        )
        val expected = linkedMapOf<UUID, DeliveryFailure>()
        open { db ->
            val drafts = WorkReportDrafts(owner, RoomDraftStore(db))
            val queue = RoomWorkReportQueue(db, clock)
            val sender = WorkReportOutbox(owner, queue)

            // Prepare the attempts before introducing a binding-wide identity block.
            val claims = reasons.mapIndexed { index, reason ->
                val draft = createReport(drafts, "Synteettinen toimistoviesti ${index + 1}")
                val locked = sender.queue(draft) as SubmitDraftResult.Locked
                assertEquals(DraftDeliveryState.QUEUED, locked.state)
                assertNull(drafts.list().single { it.reportId == draft.reportId }.deliveryFailure)

                val claim = checkNotNull(queue.claim(owner, draft.reportId))
                assertEquals(locked.queueId, claim.queueId)
                elapsedMillis += 7_000
                claim to reason
            }
            for ((claim, reason) in claims) {
                queue.finish(owner, claim, DeliveryAttemptResult.ActionRequired(reason))
                val blocked = checkNotNull(queue.read(owner, claim.reportId))
                assertEquals(DraftDeliveryState.ACTION_REQUIRED, blocked.state)
                assertEquals(reason, blocked.failure)
                assertEquals(claim.queueId, blocked.queueId)

                if (reason == DeliveryFailure.UNEXPECTED_RESPONSE) {
                    val row = checkNotNull(db.outbox().find(claim.reportId.toString()))
                    db.outbox().update(row.copy(failure = "unknown_legacy_reason"))
                }
                expected[claim.reportId] = reason
            }
        }
        open { db ->
            val drafts = WorkReportDrafts(owner, RoomDraftStore(db))
            val queue = RoomWorkReportQueue(db, clock)
            val sender = WorkReportOutbox(owner, queue)
            val model = onMain { DraftViewModel(drafts, sender) }
            try {
                for ((id, reason) in expected) {
                    await { !model.busy && model.page == DraftPage.LIST }
                    onMain {
                        assertEquals(expected.keys, model.items.map { it.reportId }.toSet())
                        val item = model.items.single { it.reportId == id }
                        assertEquals(DraftDeliveryState.ACTION_REQUIRED, item.deliveryState)
                        assertEquals(reason, item.deliveryFailure)
                        model.open(id)
                    }
                    await { !model.busy && model.page == DraftPage.REVIEW }
                    onMain {
                        assertEquals(id, model.reportId)
                        assertEquals(DraftDeliveryState.ACTION_REQUIRED, model.deliveryState)
                        assertEquals(reason, model.deliveryFailure)
                        assertFalse(model.canEdit)
                        assertFalse(model.canSubmit)
                        model.back()
                    }
                    val persisted = checkNotNull(drafts.open(id))
                    val locked = checkNotNull(queue.read(owner, id))
                    assertEquals(reason, persisted.deliveryFailure)
                    assertEquals(reason, locked.failure)
                    assertEquals(
                        SubmitDraftResult.Locked(locked.queueId, id, DraftDeliveryState.ACTION_REQUIRED, reason),
                        sender.queue(persisted),
                    )
                }
            } finally {
                onMain { model.viewModelScope.cancel() }
            }
        }
    }

    @Test
    fun differentWorkerOrCompanyCannotReadOrDeliverTheOwnersLockedReport() = withDatabase { open ->
        val clock = OutboxClock { OutboxClockReading("test-boot", 0L) }
        lateinit var original: StoredDraft
        lateinit var lock: SubmitDraftResult.Locked
        lateinit var frozenBody: ByteArray
        open { db ->
            val drafts = WorkReportDrafts(owner, RoomDraftStore(db))
            val queue = RoomWorkReportQueue(db, clock)
            original = createReport(drafts, "Synteettinen oma raportti")
            lock = WorkReportOutbox(owner, queue).queue(original) as SubmitDraftResult.Locked
            frozenBody = checkNotNull(queue.read(owner, original.reportId)).body
        }
        open { db ->
            val drafts = RoomDraftStore(db)
            val queue = RoomWorkReportQueue(db, clock)
            val otherBindings = listOf(owner.copy(uid = "other-worker"), owner.copy(cloudCompanyId = "other-company"))
            for (binding in otherBindings) {
                val theirDrafts = WorkReportDrafts(binding, drafts)
                val theirReport = createReport(theirDrafts, "Synteettinen toinen raportti")
                val theirSender = WorkReportOutbox(binding, queue)
                assertEquals(listOf(theirReport.reportId), theirDrafts.list().map { it.reportId })
                assertNull(theirDrafts.open(original.reportId))
                assertNull(theirDrafts.save(original.reportId, original.revision, theirReport.content))
                assertNull(queue.read(binding, original.reportId))
                assertEquals(SubmitDraftResult.Conflict, theirSender.queue(original))
                assertNull(queue.claim(binding, original.reportId))
                assertNull(theirSender.deliver(original.reportId) { _, _, _ ->
                    error("A foreign report reached the transport")
                })
            }

            val ownerDrafts = WorkReportDrafts(owner, drafts)
            assertEquals(listOf(original.reportId), ownerDrafts.list().map { it.reportId })
            assertEquals(original.copy(deliveryState = DraftDeliveryState.QUEUED), ownerDrafts.open(original.reportId))
            assertEquals(lock, WorkReportOutbox(owner, queue).queue(original))
            val preserved = checkNotNull(queue.read(owner, original.reportId))
            assertEquals(lock.queueId, preserved.queueId)
            assertEquals(DraftDeliveryState.QUEUED, preserved.state)
            assertEquals(0, preserved.attempts)
            assertArrayEquals(frozenBody, preserved.body)
        }
    }

    @Test
    fun receivedIsProjectedOnlyAfterTheReceiptTransactionCommits() = withDatabase { open ->
        var elapsedMillis = 0L
        val clock = OutboxClock { OutboxClockReading("test-boot", elapsedMillis) }
        lateinit var lock: SubmitDraftResult.Locked
        lateinit var frozenBody: ByteArray
        open { db ->
            val drafts = WorkReportDrafts(owner, RoomDraftStore(db))
            val queue = RoomWorkReportQueue(db, clock)
            val sender = WorkReportOutbox(owner, queue)
            lock = sender.queue(createReport(drafts, "Synteettinen kuittauskoe")) as SubmitDraftResult.Locked
            frozenBody = checkNotNull(queue.read(owner, lock.reportId)).body

            db.openHelper.writableDatabase.execSQL("""
                CREATE TRIGGER reject_receipt_update BEFORE UPDATE OF cloudReceivedAt ON report_outbox
                WHEN NEW.cloudReceivedAt IS NOT NULL
                BEGIN SELECT RAISE(ABORT, 'synthetic receipt write rejection'); END
            """.trimIndent())
            assertThrows(SQLiteConstraintException::class.java) {
                sender.deliver(lock.reportId) { binding, id, bytes ->
                    assertEquals(owner, binding)
                    assertEquals(lock.reportId, id)
                    assertArrayEquals(frozenBody, bytes)
                    assertPendingReceipt(drafts, queue, id)
                    DeliveryAttemptResult.Accepted(receipt)
                }
            }
            assertPendingReceipt(drafts, queue, lock.reportId)
            db.openHelper.writableDatabase.execSQL("DROP TRIGGER reject_receipt_update")
        }
        open { db ->
            val drafts = WorkReportDrafts(owner, RoomDraftStore(db))
            val queue = RoomWorkReportQueue(db, clock)
            val sender = WorkReportOutbox(owner, queue)
            assertPendingReceipt(drafts, queue, lock.reportId)
            elapsedMillis += 30_000
            val accepted = checkNotNull(sender.deliver(lock.reportId) { _, id, bytes ->
                assertEquals(lock.reportId, id)
                assertPendingReceipt(drafts, queue, id)
                assertArrayEquals(frozenBody, bytes)
                DeliveryAttemptResult.Accepted(receipt)
            })
            assertEquals(DraftDeliveryState.RECEIVED, accepted.state)
            assertEquals(lock.queueId, accepted.queueId)
            assertEquals(receipt, accepted.cloudReceivedAt)
            assertEquals(2, accepted.attempts)
        }
        open { db ->
            val drafts = WorkReportDrafts(owner, RoomDraftStore(db))
            val queue = RoomWorkReportQueue(db, clock)
            val item = drafts.list().single()
            val opened = checkNotNull(drafts.open(lock.reportId))
            val persisted = checkNotNull(queue.read(owner, lock.reportId))
            assertEquals(DraftDeliveryState.RECEIVED, item.deliveryState)
            assertEquals(DraftDeliveryState.RECEIVED, opened.deliveryState)
            assertNull(item.deliveryFailure)
            assertNull(opened.deliveryFailure)
            assertEquals(lock.queueId, persisted.queueId)
            assertEquals(receipt, persisted.cloudReceivedAt)
            assertArrayEquals(frozenBody, persisted.body)
        }
    }

    private fun assertPendingReceipt(drafts: WorkReportDrafts, queue: RoomWorkReportQueue, id: UUID) {
        assertEquals(DraftDeliveryState.RETRY_WAIT, drafts.list().single().deliveryState)
        assertEquals(DraftDeliveryState.RETRY_WAIT, drafts.open(id)?.deliveryState)
        val queued = checkNotNull(queue.read(owner, id))
        assertEquals(DraftDeliveryState.RETRY_WAIT, queued.state)
        assertNull(queued.cloudReceivedAt)
    }

    private fun createReport(drafts: WorkReportDrafts, title: String): StoredDraft {
        val draft = drafts.create()
        return checkNotNull(drafts.save(draft.reportId, draft.revision, DraftContent(
            title = title,
            site = DraftSite(name = "Synteettinen kohde"),
            officeMessage = "Paikallinen testiviesti",
        )))
    }

    private fun withDatabase(test: (open: ((DraftDatabase) -> Unit) -> Unit) -> Unit) {
        val name = "wr02-delivery-${UUID.randomUUID()}.db"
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

    private fun await(condition: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 5_000
        while (!onMain(condition)) {
            check(SystemClock.elapsedRealtime() < deadline) { "Draft state did not settle" }
            Thread.sleep(10)
        }
    }

    private fun <T> onMain(action: () -> T): T {
        var result: Result<T>? = null
        instrumentation.runOnMainSync { result = runCatching(action) }
        return checkNotNull(result).getOrThrow()
    }
}
