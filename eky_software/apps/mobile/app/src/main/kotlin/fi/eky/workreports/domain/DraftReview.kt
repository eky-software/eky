package fi.eky.workreports.domain

import java.time.LocalDate
import java.time.format.DateTimeParseException

internal object DraftLimits {
    const val TITLE = 200
    const val AUTHOR_NAME = 200
    const val SITE_TEXT = 500
    const val DESCRIPTION = 5_000
    const val MATERIAL_NAME = 5_000
    const val MATERIAL_UNIT = 8
    const val OFFICE_MESSAGE = 10_000
    const val ENTRY_COUNT = 200
    const val MATERIAL_COUNT = 500
    const val REPORT_BYTES = 256 * 1024

    const val WORK_HOURS_HUNDREDTHS = 2_400
    const val MATERIAL_QUANTITY_HUNDREDTHS = 99_999_999
}

internal data class DraftReview(
    val totalWorkHoursHundredths: Long?,
    val firstWorkDate: LocalDate?,
    val lastWorkDate: LocalDate?,
    val materialRowCount: Long,
    val materialTotals: List<DraftMaterialTotal>?,
    val issues: List<DraftIssue>,
)

internal data class DraftMaterialTotal(
    val name: String,
    val unit: String,
    val quantityHundredths: Long,
)

internal data class DraftIssue(
    val kind: DraftIssueKind,
    val entryIndex: Int? = null,
    val materialIndex: Int? = null,
)

internal enum class DraftIssueKind {
    TITLE,
    AUTHOR_NAME,
    SITE_MISSING,
    SITE_NAME,
    SITE_ADDRESS,
    SITE_ORGANIZATION,
    OFFICE_MESSAGE,
    REPORT_EMPTY,
    TOO_MANY_ENTRIES,
    TOO_MANY_MATERIALS,
    WORK_DATE,
    DESCRIPTION,
    WORK_HOURS,
    ENTRY_EMPTY,
    MATERIAL_NAME,
    MATERIAL_QUANTITY,
    MATERIAL_UNIT,
}

private val decimalInput = Regex("""[0-9]+(?:[.,][0-9]{1,2})?""")
private val dateInput = Regex("""[0-9]{4}-[0-9]{2}-[0-9]{2}""")
private val unitInput = Regex("""[\p{L}\p{N}.\-]+""")
private val lineBreak = Regex("""[\n\r\u000B\f\u0085\u2028\u2029]""")

internal fun reviewDraft(content: DraftContent): DraftReview {
    val issues = mutableListOf<DraftIssue>()
    fun addIssue(kind: DraftIssueKind) {
        issues += DraftIssue(kind)
    }

    if (!validText(content.title, DraftLimits.TITLE) || !hasReportText(content.title)) {
        addIssue(DraftIssueKind.TITLE)
    }
    if (!validText(content.authorName, DraftLimits.AUTHOR_NAME) ||
        (hasReportText(content.authorName) && lineBreak.containsMatchIn(content.authorName))
    ) {
        addIssue(DraftIssueKind.AUTHOR_NAME)
    }

    val site = content.site
    if (!hasReportText(site.name) && !hasReportText(site.address)) {
        addIssue(DraftIssueKind.SITE_MISSING)
    }
    if (!validText(site.name, DraftLimits.SITE_TEXT)) addIssue(DraftIssueKind.SITE_NAME)
    if (!validText(site.address, DraftLimits.SITE_TEXT)) addIssue(DraftIssueKind.SITE_ADDRESS)
    if (!validText(site.organizationName, DraftLimits.SITE_TEXT)) {
        addIssue(DraftIssueKind.SITE_ORGANIZATION)
    }

    if (!validText(content.officeMessage, DraftLimits.OFFICE_MESSAGE)) {
        addIssue(DraftIssueKind.OFFICE_MESSAGE)
    }
    if (content.entries.isEmpty() && !hasReportText(content.officeMessage)) {
        addIssue(DraftIssueKind.REPORT_EMPTY)
    }
    if (content.entries.size > DraftLimits.ENTRY_COUNT) addIssue(DraftIssueKind.TOO_MANY_ENTRIES)
    val materialRowCount = content.entries.sumOf { it.materials.size.toLong() }
    if (materialRowCount > DraftLimits.MATERIAL_COUNT) addIssue(DraftIssueKind.TOO_MANY_MATERIALS)

    var hours = 0L
    var firstDate: LocalDate? = null
    var lastDate: LocalDate? = null
    val materialTotals = linkedMapOf<Pair<String, String>, Long>()

    for ((entryIndex, entry) in content.entries.withIndex()) {
        val date = parseWorkDate(entry.workDate)
        if (date == null) {
            issues += DraftIssue(DraftIssueKind.WORK_DATE, entryIndex)
        } else {
            if (firstDate == null || date < firstDate) firstDate = date
            if (lastDate == null || date > lastDate) lastDate = date
        }
        if (!validText(entry.description, DraftLimits.DESCRIPTION)) {
            issues += DraftIssue(DraftIssueKind.DESCRIPTION, entryIndex)
        }
        val hasHours = hasReportText(entry.workHours)
        if (hasHours) {
            val value = parseHundredths(entry.workHours, DraftLimits.WORK_HOURS_HUNDREDTHS)
            if (value == null) {
                issues += DraftIssue(DraftIssueKind.WORK_HOURS, entryIndex)
            } else {
                hours += value
            }
        }
        if (!hasReportText(entry.description) && !hasHours && entry.materials.isEmpty()) {
            issues += DraftIssue(DraftIssueKind.ENTRY_EMPTY, entryIndex)
        }

        for ((materialIndex, material) in entry.materials.withIndex()) {
            val hasName = validText(material.name, DraftLimits.MATERIAL_NAME) &&
                hasReportText(material.name)
            val quantity = parseHundredths(material.quantity, DraftLimits.MATERIAL_QUANTITY_HUNDREDTHS)
            val unit = trimReportWhitespace(material.unit)
            val hasUnit = unit.length <= DraftLimits.MATERIAL_UNIT && unitInput.matches(unit)
            if (!hasName) issues += DraftIssue(DraftIssueKind.MATERIAL_NAME, entryIndex, materialIndex)
            if (quantity == null) {
                issues += DraftIssue(DraftIssueKind.MATERIAL_QUANTITY, entryIndex, materialIndex)
            }
            if (!hasUnit) issues += DraftIssue(DraftIssueKind.MATERIAL_UNIT, entryIndex, materialIndex)

            if (hasName && quantity != null && hasUnit) {
                val key = material.name to unit
                materialTotals[key] = (materialTotals[key] ?: 0L) + quantity
            }
        }
    }

    return DraftReview(
        totalWorkHoursHundredths = hours.takeUnless {
            issues.any { it.kind == DraftIssueKind.WORK_HOURS }
        },
        firstWorkDate = firstDate,
        lastWorkDate = lastDate,
        materialRowCount = materialRowCount,
        materialTotals = materialTotals.map { (key, quantity) ->
            DraftMaterialTotal(key.first, key.second, quantity)
        }.takeUnless {
            issues.any { it.materialIndex != null }
        },
        issues = issues.toList(),
    )
}

private fun parseWorkDate(value: String): LocalDate? {
    if (!dateInput.matches(value) || value.startsWith("0000")) return null
    return try {
        LocalDate.parse(value)
    } catch (_: DateTimeParseException) {
        null
    }
}

internal fun parseHundredths(value: String, max: Int): Long? {
    val raw = trimReportWhitespace(value)
    if (!decimalInput.matches(raw)) return null

    val parts = raw.split('.', ',', limit = 2)
    val whole = parts[0].toLongOrNull() ?: return null
    if (whole > max / 100) return null
    val fraction = parts.getOrElse(1) { "" }.padEnd(2, '0').toInt()
    return (whole * 100 + fraction).takeIf { it in 1L..max.toLong() }
}

internal fun hasReportText(value: String): Boolean =
    value.any { !isReportWhitespace(it) }

internal fun trimReportWhitespace(value: String): String =
    value.trim(::isReportWhitespace)

private fun isReportWhitespace(value: Char): Boolean = when (value) {
    // Unicode White_Space plus U+FEFF, as in the shared report validator.
    in '\u0009'..'\u000D', ' ', '\u0085', '\u00A0', '\u1680',
    in '\u2000'..'\u200A', '\u2028', '\u2029', '\u202F', '\u205F',
    '\u3000', '\uFEFF' -> true
    else -> false
}

private fun validText(value: String, maxLength: Int): Boolean {
    if (value.length > maxLength) return false
    var index = 0
    while (index < value.length) {
        val character = value[index++]
        if (character.isHighSurrogate()) {
            if (index == value.length || !value[index++].isLowSurrogate()) return false
        } else if (character.isLowSurrogate()) {
            return false
        }
    }
    return true
}
