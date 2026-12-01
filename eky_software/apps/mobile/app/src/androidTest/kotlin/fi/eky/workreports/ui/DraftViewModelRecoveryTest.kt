package fi.eky.workreports.ui

import android.os.SystemClock
import androidx.lifecycle.viewModelScope
import androidx.test.platform.app.InstrumentationRegistry
import fi.eky.workreports.application.DraftListItem
import fi.eky.workreports.application.DraftStore
import fi.eky.workreports.application.StoredDraft
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportDrafts
import fi.eky.workreports.domain.DraftContent
import kotlinx.coroutines.cancel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.util.UUID
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class DraftViewModelRecoveryTest {
    @Test
    fun failedListReloadCannotDiscardAnEditWhoseSaveFailed() = withEditor { model, store ->
        store.failList.set(true)
        onMain { model.back() }
        await { !model.busy && model.actionFailed }

        store.failSave.set(true)
        val changed = "Uusin tallentamaton muokkaus"
        onMain { model.edit { it.copy(officeMessage = changed) } }
        await { model.saveStatus == SaveStatus.FAILED }

        val listCalls = store.listCalls.get()
        onMain {
            model.retryLoad()
            assertEquals(DraftPage.EDIT, model.page)
            assertEquals(changed, model.content.officeMessage)
            assertEquals(SaveStatus.FAILED, model.saveStatus)
            assertFalse(model.busy)
            model.retrySave()
        }
        await { model.saveStatus == SaveStatus.SAVED }
        assertEquals(listCalls, store.listCalls.get())
        assertEquals(changed, store.draft.content.officeMessage)
        assertEquals(listOf(0L, 0L), store.saveRevisions.toList())
    }

    @Test
    fun revisionConflictLocksEditorAndReopenPreservesInputUntilReadSucceeds() = withEditor { model, store ->
        store.draft = store.draft.copy(revision = 1, content = DraftContent(title = "Toisen näkymän versio"))
        onMain { model.edit { it.copy(title = "Oma tallentamaton versio") } }
        await { model.saveStatus == SaveStatus.CONFLICT }

        onMain {
            assertFalse(model.canEdit)
            model.edit { error("Conflict must block even the edit callback") }
            model.retrySave()
            model.back()
            assertEquals("Oma tallentamaton versio", model.content.title)
        }
        assertEquals(listOf(0L), store.saveRevisions.toList())
        assertEquals("Toisen näkymän versio", store.draft.content.title)

        store.failFind.set(true)
        onMain { model.reopenSavedVersion() }
        await { !model.busy && model.actionFailed }
        onMain {
            assertFalse(model.canEdit)
            assertEquals("Oma tallentamaton versio", model.content.title)
            model.retryLoad()
        }
        await { model.canEdit }
        onMain {
            assertEquals(store.draft.reportId, model.reportId)
            assertEquals("Toisen näkymän versio", model.content.title)
            model.edit { it.copy(officeMessage = "Uusi muokkaus tallennetun version pohjalta") }
        }
        await { model.saveStatus == SaveStatus.SAVED }
        assertEquals(listOf(0L, 1L), store.saveRevisions.toList())
        assertEquals(2L, store.draft.revision)
        assertEquals("Toisen näkymän versio", store.draft.content.title)
    }

    @Test
    fun reconfirmingSameBindingDuringAutosavePreservesLastEditAndReportId() {
        val store = TestStore()
        val binding = VerifiedDraftBinding("test-environment", "test-project", "test-worker", "test-company")
        val session = DraftEditorSession()
        val releaseFirstSave = CountDownLatch(1)
        store.releaseFirstSave = releaseFirstSave
        try {
            val editor = onMain {
                session.open(binding, { true }, {}) { guard ->
                    DraftViewModel(WorkReportDrafts(binding, store), sessionGuard = guard)
                }
            }
            await { !editor.busy }
            onMain { editor.open(store.draft.reportId) }
            await { editor.canEdit }
            onMain { editor.edit { it.copy(title = "Ensimmäinen muutos") } }
            assertTrue(store.firstSaveStarted.await(5, TimeUnit.SECONDS))
            onMain {
                editor.edit { it.copy(title = "Viimeinen muutos") }
                assertSame(editor, session.open(binding, { true }, { error("Binding did not change") }) {
                    error("Same binding must keep the editor")
                })
            }
            releaseFirstSave.countDown()
            await { editor.saveStatus == SaveStatus.SAVED }
            assertEquals("Viimeinen muutos", store.draft.content.title)
            assertEquals(listOf(0L, 1L), store.saveRevisions.toList())
            onMain { assertEquals(store.draft.reportId, editor.reportId) }
        } finally {
            releaseFirstSave.countDown()
            onMain { session.close() }
        }
    }

    @Test
    fun differentUidOrCompanyClosesPreviousEditor() {
        val binding = VerifiedDraftBinding("test-environment", "test-project", "test-worker", "test-company")
        for (replacement in listOf(binding.copy(uid = "other-worker"), binding.copy(cloudCompanyId = "other-company"))) {
            val session = DraftEditorSession()
            val store = TestStore()
            try {
                val previous = onMain {
                    session.open(binding, { true }, {}) { guard ->
                        DraftViewModel(WorkReportDrafts(binding, store), sessionGuard = guard)
                    }
                }
                await { !previous.busy }
                onMain { previous.open(store.draft.reportId) }
                await { previous.canEdit }
                onMain {
                    val next = session.open(replacement, { true }, {}) { guard ->
                        DraftViewModel(WorkReportDrafts(replacement, TestStore()), sessionGuard = guard)
                    }
                    assertNotSame(previous, next)
                    assertFalse(previous.canEdit)
                    assertNull(previous.reportId)
                }
            } finally {
                onMain { session.close() }
            }
        }
    }

    private fun withEditor(test: (DraftViewModel, TestStore) -> Unit) {
        val store = TestStore()
        val binding = VerifiedDraftBinding("test-environment", "test-project", "test-worker", "test-company")
        val model = onMain { DraftViewModel(WorkReportDrafts(binding, store)) }
        try {
            await { !model.busy }
            onMain { model.open(store.draft.reportId) }
            await { model.canEdit }
            test(model, store)
        } finally {
            onMain { model.viewModelScope.cancel() }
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
        InstrumentationRegistry.getInstrumentation().runOnMainSync { result = runCatching(action) }
        return checkNotNull(result).getOrThrow()
    }

    private class TestStore : DraftStore {
        @Volatile
        var draft = StoredDraft(UUID.randomUUID(), 0, DraftContent(title = "Alkuperäinen"))
        val failList = AtomicBoolean()
        val failFind = AtomicBoolean()
        val failSave = AtomicBoolean()
        val listCalls = AtomicInteger()
        val saveRevisions = CopyOnWriteArrayList<Long>()
        val firstSaveStarted = CountDownLatch(1)
        var releaseFirstSave: CountDownLatch? = null

        override fun list(binding: VerifiedDraftBinding): List<DraftListItem> {
            listCalls.incrementAndGet()
            if (failList.getAndSet(false)) throw IOException("Synthetic list failure")
            return listOf(DraftListItem(draft.reportId, draft.content.title, "", ""))
        }

        override fun find(binding: VerifiedDraftBinding, reportId: UUID): StoredDraft? {
            if (failFind.getAndSet(false)) throw IOException("Synthetic read failure")
            return draft.takeIf { it.reportId == reportId }
        }

        override fun insert(binding: VerifiedDraftBinding, draft: StoredDraft) {
            error("This test uses an existing draft")
        }

        @Synchronized
        override fun update(
            binding: VerifiedDraftBinding,
            reportId: UUID,
            expectedRevision: Long,
            content: DraftContent,
        ): Boolean {
            saveRevisions += expectedRevision
            if (expectedRevision == 0L) {
                firstSaveStarted.countDown()
                releaseFirstSave?.let { check(it.await(8, TimeUnit.SECONDS)) }
            }
            if (failSave.getAndSet(false)) throw IOException("Synthetic save failure")
            if (draft.reportId != reportId || draft.revision != expectedRevision) return false
            draft = draft.copy(revision = expectedRevision + 1, content = content)
            return true
        }
    }
}
