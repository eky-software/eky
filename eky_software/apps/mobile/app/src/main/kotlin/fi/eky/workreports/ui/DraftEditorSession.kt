package fi.eky.workreports.ui

import fi.eky.workreports.application.VerifiedDeliverySession
import fi.eky.workreports.application.VerifiedDraftBinding

/** Owns the editor for a verified local binding on the main thread. */
internal class DraftEditorSession {
    private var active: Editor? = null
    val guard: VerifiedDeliverySession? get() = active?.guard

    fun open(
        binding: VerifiedDraftBinding,
        accountIsCurrent: () -> Boolean,
        beforeReplace: () -> Unit,
        create: (VerifiedDeliverySession) -> DraftViewModel,
    ): DraftViewModel {
        active?.let { if (it.guard.binding == binding) return it.model }
        beforeReplace()
        close()
        val guard = VerifiedDeliverySession(binding, canSubmit = false, accountIsCurrent = accountIsCurrent)
        val model = create(guard)
        active = Editor(guard, model)
        return model
    }

    fun close() {
        val previous = active ?: return
        active = null
        previous.guard.close()
        previous.model.closeSession()
    }

    private data class Editor(val guard: VerifiedDeliverySession, val model: DraftViewModel)
}
