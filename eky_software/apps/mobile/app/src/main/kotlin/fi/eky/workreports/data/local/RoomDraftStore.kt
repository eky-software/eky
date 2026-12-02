package fi.eky.workreports.data.local

import fi.eky.workreports.application.DraftDeliveryState
import fi.eky.workreports.application.DraftListItem
import fi.eky.workreports.application.DraftStore
import fi.eky.workreports.application.StoredDraft
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.domain.DraftContent
import fi.eky.workreports.domain.DraftEntry
import fi.eky.workreports.domain.DraftMaterial
import fi.eky.workreports.domain.DraftSite
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import java.util.UUID
import java.util.concurrent.Callable

internal class RoomDraftStore(private val database: DraftDatabase) : DraftStore {
    private val dao = database.drafts()

    override fun list(binding: VerifiedDraftBinding): List<DraftListItem> =
        with(binding) {
            dao.list(environmentId, firebaseProjectId, uid, cloudCompanyId)
                .map(DraftListRow::toListItem)
        }

    override fun observeList(binding: VerifiedDraftBinding): Flow<List<DraftListItem>> =
        with(binding) {
            dao.observeList(environmentId, firebaseProjectId, uid, cloudCompanyId)
                .map { rows -> rows.map(DraftListRow::toListItem) }
                .distinctUntilChanged()
        }

    override fun find(binding: VerifiedDraftBinding, reportId: UUID): StoredDraft? =
        database.runInTransaction(Callable {
            val row = findRow(binding, reportId) ?: return@Callable null
            val materials = dao.materials(row.reportId).groupBy { it.entryPosition }
            val entries = dao.entries(row.reportId).map { entry ->
                DraftEntry(
                    workDate = entry.workDate,
                    description = entry.description,
                    workHours = entry.workHours,
                    materials = materials[entry.position].orEmpty().map {
                        DraftMaterial(it.name, it.quantity, it.unit)
                    },
                )
            }
            val queued = database.outbox().find(row.reportId)
            val state = queued?.state?.let(DraftDeliveryState::fromStored)
            StoredDraft(
                reportId, row.revision,
                DraftContent(
                    title = row.title,
                    authorName = row.authorName,
                    site = DraftSite(row.siteName, row.siteAddress, row.organizationName),
                    entries = entries,
                    officeMessage = row.officeMessage,
                ),
                deliveryState = state,
                deliveryFailure = deliveryFailureFromStored(state, queued?.failure),
            )
        })

    override fun insert(binding: VerifiedDraftBinding, draft: StoredDraft) {
        val id = draft.reportId.toString()
        val content = draft.content
        database.runInTransaction {
            dao.insert(
                DraftRow(
                    id, binding.environmentId, binding.firebaseProjectId, binding.uid,
                    binding.cloudCompanyId, draft.revision, content.title, content.authorName,
                    content.site.name, content.site.address, content.site.organizationName,
                    content.officeMessage,
                ),
            )
            insertEntries(id, content.entries)
        }
    }

    override fun update(
        binding: VerifiedDraftBinding,
        reportId: UUID,
        expectedRevision: Long,
        content: DraftContent,
    ): Boolean = database.runInTransaction(Callable {
        val current = findRow(binding, reportId) ?: return@Callable false
        if (current.revision != expectedRevision || database.outbox().find(current.reportId) != null) {
            return@Callable false
        }

        dao.replace(
            current.copy(
                revision = expectedRevision + 1,
                title = content.title,
                authorName = content.authorName,
                siteName = content.site.name,
                siteAddress = content.site.address,
                organizationName = content.site.organizationName,
                officeMessage = content.officeMessage,
            ),
        )
        dao.deleteEntries(current.reportId)
        insertEntries(current.reportId, content.entries)
        true
    })

    private fun findRow(binding: VerifiedDraftBinding, id: UUID): DraftRow? =
        with(binding) {
            dao.find(id.toString(), environmentId, firebaseProjectId, uid, cloudCompanyId)
        }

    private fun insertEntries(reportId: String, entries: List<DraftEntry>) {
        dao.insertEntries(entries.mapIndexed { position, entry ->
            EntryRow(reportId, position, entry.workDate, entry.description, entry.workHours)
        })
        dao.insertMaterials(entries.flatMapIndexed { entryPosition, entry ->
            entry.materials.mapIndexed { position, material ->
                MaterialRow(reportId, entryPosition, position, material.name, material.quantity, material.unit)
            }
        })
    }
}
