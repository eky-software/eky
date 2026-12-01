package fi.eky.workreports.application

import fi.eky.workreports.domain.DraftContent
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import java.util.UUID

internal data class VerifiedDraftBinding(
    val environmentId: String,
    val firebaseProjectId: String,
    val uid: String,
    val cloudCompanyId: String,
) {
    init {
        require(
            environmentId.isNotBlank() && firebaseProjectId.isNotBlank() &&
                uid.isNotBlank() && cloudCompanyId.isNotBlank()
        )
    }
}

internal data class StoredDraft(
    val reportId: UUID,
    val revision: Long,
    val content: DraftContent,
    val deliveryState: DraftDeliveryState? = null,
    val deliveryFailure: DeliveryFailure? = null,
)

internal data class DraftListItem(
    val reportId: UUID,
    val title: String,
    val siteName: String,
    val siteAddress: String,
    val deliveryState: DraftDeliveryState? = null,
    val deliveryFailure: DeliveryFailure? = null,
)

internal interface DraftStore {
    fun list(binding: VerifiedDraftBinding): List<DraftListItem>
    fun observeList(binding: VerifiedDraftBinding): Flow<List<DraftListItem>> = emptyFlow()
    fun find(binding: VerifiedDraftBinding, reportId: UUID): StoredDraft?
    fun insert(binding: VerifiedDraftBinding, draft: StoredDraft)

    // Compare the full binding and revision in the same write that replaces the
    // content and increments the revision. Return false when no row matches.
    fun update(
        binding: VerifiedDraftBinding,
        reportId: UUID,
        expectedRevision: Long,
        content: DraftContent,
    ): Boolean
}

internal class WorkReportDrafts(
    private val binding: VerifiedDraftBinding,
    private val store: DraftStore,
) {
    fun list(): List<DraftListItem> = store.list(binding)

    fun observeList(): Flow<List<DraftListItem>> = store.observeList(binding)

    fun open(reportId: UUID): StoredDraft? = store.find(binding, reportId)

    fun create(defaultAuthorName: String = ""): StoredDraft {
        val draft = StoredDraft(UUID.randomUUID(), 0, DraftContent(authorName = defaultAuthorName))
        store.insert(binding, draft)
        return draft
    }

    fun save(reportId: UUID, expectedRevision: Long, content: DraftContent): StoredDraft? {
        require(expectedRevision in 0 until Long.MAX_VALUE)
        if (!store.update(binding, reportId, expectedRevision, content)) return null
        return StoredDraft(reportId, expectedRevision + 1, content)
    }
}
