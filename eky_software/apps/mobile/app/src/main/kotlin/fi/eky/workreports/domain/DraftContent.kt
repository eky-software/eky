package fi.eky.workreports.domain

internal data class DraftContent(
    val title: String = "",
    val authorName: String = "",
    val site: DraftSite = DraftSite(),
    val entries: List<DraftEntry> = emptyList(),
    val officeMessage: String = "",
)

internal data class DraftSite(
    val name: String = "",
    val address: String = "",
    val organizationName: String = "",
)

// Keep editable text, including incomplete input, across autosaves.
internal data class DraftEntry(
    val workDate: String,
    val description: String = "",
    val workHours: String = "",
    val materials: List<DraftMaterial> = emptyList(),
)

internal data class DraftMaterial(
    val name: String = "",
    val quantity: String = "",
    val unit: String = "",
)
