package fi.eky.workreports.ui

import android.os.SystemClock
import androidx.lifecycle.viewModelScope
import androidx.room.Room
import androidx.test.platform.app.InstrumentationRegistry
import fi.eky.workreports.application.DraftDeliveryState
import fi.eky.workreports.application.StoredDraft
import fi.eky.workreports.application.SubmitDraftResult
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportDrafts
import fi.eky.workreports.application.WorkReportOutbox
import fi.eky.workreports.data.local.DraftDatabase
import fi.eky.workreports.data.local.OutboxDao
import fi.eky.workreports.data.local.OutboxClock
import fi.eky.workreports.data.local.OutboxClockReading
import fi.eky.workreports.data.local.RoomDraftStore
import fi.eky.workreports.data.local.RoomWorkReportQueue
import fi.eky.workreports.domain.DraftContent
import fi.eky.workreports.domain.DraftEntry
import fi.eky.workreports.domain.DraftFreezeResult
import fi.eky.workreports.domain.DraftLimits
import fi.eky.workreports.domain.DraftSite
import fi.eky.workreports.domain.freezeWorkReport
import kotlinx.coroutines.cancel
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DraftSubmissionRevisionTest {
    private val binding = VerifiedDraftBinding("test-environment", "test-project", "test-worker", "test-company")

    private val originalContent = DraftContent(
        title = "Original saved report",
        site = DraftSite(name = "Test site", address = "Test address"),
        officeMessage = "Original message",
    )

    @Test
    fun staleReviewConflictsAfterAnotherViewSavesAndLocksNewerContent() {
        assertStaleReviewConflicts(originalContent)
    }

    @Test
    fun staleIncompleteReviewConflictsAfterAnotherViewLocksTheCorrectedReport() {
        assertStaleReviewConflicts(originalContent.copy(title = ""), SubmissionIssue.INVALID)
    }

    @Test
    fun staleOversizedReviewConflictsAfterAnotherViewLocksTheSmallerReport() {
        val description = "x".repeat(DraftLimits.DESCRIPTION)
        val entries = List(DraftLimits.REPORT_BYTES / DraftLimits.DESCRIPTION + 1) {
            DraftEntry(workDate = "2026-01-12", description = description)
        }
        assertStaleReviewConflicts(originalContent.copy(entries = entries), SubmissionIssue.TOO_LARGE)
    }

    private fun assertStaleReviewConflicts(
        content: DraftContent,
        currentIssue: SubmissionIssue? = null,
    ) = withTwoViews(content) { first, second, drafts, queue, outbox, draft, dao ->
        onMain {
            first.review()
            assertTrue(first.canSubmit)
        }
        if (currentIssue != null) {
            onMain { first.submit() }
            await { !first.busy }
            onMain {
                assertEquals(currentIssue, first.submissionIssue)
                assertEquals(DraftPage.REVIEW, first.page)
                assertTrue(first.canSubmit)
                assertNull(first.deliveryState)
            }
            assertNull(dao.find(draft.reportId.toString()))
        }

        val replacement = originalContent.copy(title = "Newer saved report", officeMessage = "Newer message")
        onMain { second.edit { replacement } }
        await { second.saveStatus == SaveStatus.SAVED }
        val latest = checkNotNull(drafts.open(draft.reportId))
        assertEquals(draft.revision + 1, latest.revision)
        assertEquals(replacement, latest.content)
        onMain {
            second.review()
            second.submit()
        }
        await { !second.busy && second.deliveryState == DraftDeliveryState.QUEUED }
        val locked = checkNotNull(dao.find(draft.reportId.toString()))
        assertArrayEquals(frozen(latest), locked.body)

        onMain { first.submit() }
        await { !first.busy }
        onMain {
            assertEquals(SaveStatus.CONFLICT, first.saveStatus)
            assertEquals(DraftPage.EDIT, first.page)
            assertEquals(draft.reportId, first.reportId)
            assertEquals(content, first.content)
            assertNull(first.submissionIssue)
            assertNull(first.deliveryState)
            assertFalse(first.canEdit)
            assertFalse(first.canSubmit)
        }
        assertEquals(SubmitDraftResult.Conflict, outbox.queue(draft))
        assertEquals(SubmitDraftResult.Conflict, queue.enqueue(binding, draft) { error("Stale content was frozen") })
        assertEquals(
            SubmitDraftResult.Conflict,
            queue.enqueue(binding.copy(uid = "other-test-worker"), latest) { error("Unowned content was frozen") },
        )

        onMain { first.reopenSavedVersion() }
        await { !first.busy }
        onMain {
            assertEquals(DraftPage.REVIEW, first.page)
            assertEquals(draft.reportId, first.reportId)
            assertEquals(latest.content, first.content)
            assertEquals(DraftDeliveryState.QUEUED, first.deliveryState)
            assertFalse(first.canEdit)
            assertFalse(first.canSubmit)
        }
        val unchanged = checkNotNull(dao.find(draft.reportId.toString()))
        assertEquals(locked, unchanged.copy(body = locked.body))
        assertArrayEquals(locked.body, unchanged.body)
    }

    @Test
    fun repeatedSubmissionFromTwoViewsOfSameRevisionKeepsOneLock() = withTwoViews { first, second, drafts, queue, outbox, draft, _ ->
        onMain {
            first.review()
            second.review()
            first.submit()
            first.submit()
        }
        await { !first.busy && first.deliveryState == DraftDeliveryState.QUEUED }
        val original = checkNotNull(queue.read(binding, draft.reportId))
        onMain {
            second.submit()
            second.submit()
        }
        await { !second.busy && second.deliveryState == DraftDeliveryState.QUEUED }
        onMain {
            assertEquals(draft.content, first.content)
            assertEquals(draft.content, second.content)
            assertFalse(first.canSubmit)
            assertFalse(second.canSubmit)
        }
        assertEquals(
            SubmitDraftResult.Locked(original.queueId, draft.reportId, DraftDeliveryState.QUEUED),
            outbox.queue(draft),
        )
        val repeated = checkNotNull(queue.read(binding, draft.reportId))
        assertEquals(original.queueId, repeated.queueId)
        assertEquals(original.stateVersion, repeated.stateVersion)
        assertArrayEquals(frozen(draft), repeated.body)
        assertEquals(draft.revision, drafts.open(draft.reportId)?.revision)
    }

    private fun withTwoViews(
        content: DraftContent = originalContent,
        test: (
            DraftViewModel,
            DraftViewModel,
            WorkReportDrafts,
            RoomWorkReportQueue,
            WorkReportOutbox,
            StoredDraft,
            OutboxDao,
        ) -> Unit,
    ) {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val database = Room.inMemoryDatabaseBuilder(context, DraftDatabase::class.java).build()
        val models = mutableListOf<DraftViewModel>()
        try {
            val drafts = WorkReportDrafts(binding, RoomDraftStore(database))
            val queue = RoomWorkReportQueue(database, OutboxClock { OutboxClockReading("test", 0L) })
            val outbox = WorkReportOutbox(binding, queue)
            val created = drafts.create()
            val draft = checkNotNull(drafts.save(created.reportId, created.revision, content))
            repeat(2) {
                models += onMain { DraftViewModel(drafts, outbox) }
            }
            await { models.all { !it.busy } }
            onMain { models.forEach { it.open(draft.reportId) } }
            await { models.all { it.canEdit } }
            test(models[0], models[1], drafts, queue, outbox, draft, database.outbox())
        } finally {
            onMain { models.forEach { it.viewModelScope.cancel() } }
            database.close()
        }
    }

    private fun frozen(draft: StoredDraft): ByteArray =
        (freezeWorkReport(draft.reportId, draft.content) as DraftFreezeResult.Ready).body

    private fun await(condition: () -> Boolean) {
        val deadline = SystemClock.elapsedRealtime() + 5_000
        while (!onMain(condition)) {
            check(SystemClock.elapsedRealtime() < deadline) { "Draft state did not settle" }
            Thread.sleep(10)
        }
    }

    private fun <T> onMain(action: () -> T): T {
        var result: Result<T>? = null
        InstrumentationRegistry.getInstrumentation().runOnMainSync { result = runCatching(action) }
        return checkNotNull(result).getOrThrow()
    }
}
