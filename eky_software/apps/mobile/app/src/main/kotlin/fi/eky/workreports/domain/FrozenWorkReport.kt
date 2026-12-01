package fi.eky.workreports.domain

import java.util.UUID

internal sealed interface DraftFreezeResult {
    data class Ready(val body: ByteArray) : DraftFreezeResult
    data object Invalid : DraftFreezeResult
    data object TooLarge : DraftFreezeResult
}

/** Produce the immutable v1 submission bytes before the caller locks the draft. */
internal fun freezeWorkReport(reportId: UUID, content: DraftContent): DraftFreezeResult {
    if (reportId.version() != 4 || reportId.variant() != 2 || reviewDraft(content).issues.isNotEmpty()) {
        return DraftFreezeResult.Invalid
    }

    val json = buildString {
        append("{\"schemaVersion\":1,\"reportId\":")
        appendJsonString(reportId.toString())
        if (hasReportText(content.authorName)) {
            append(",\"authorName\":")
            appendJsonString(content.authorName)
        }
        append(",\"title\":")
        appendJsonString(content.title)
        append(",\"site\":{\"name\":")
        appendJsonString(content.site.name)
        append(",\"address\":")
        appendJsonString(content.site.address)
        append(",\"organizationName\":")
        appendJsonString(content.site.organizationName)
        append("},\"entries\":[")
        content.entries.forEachIndexed { index, entry ->
            if (index != 0) append(',')
            append("{\"workDate\":")
            appendJsonString(entry.workDate)
            append(",\"description\":")
            appendJsonString(entry.description)
            if (hasReportText(entry.workHours)) {
                append(",\"workHoursHundredths\":")
                append(checkNotNull(parseHundredths(entry.workHours, DraftLimits.WORK_HOURS_HUNDREDTHS)))
            }
            append(",\"materials\":[")
            entry.materials.forEachIndexed { materialIndex, material ->
                if (materialIndex != 0) append(',')
                append("{\"name\":")
                appendJsonString(material.name)
                append(",\"quantityHundredths\":")
                append(checkNotNull(parseHundredths(material.quantity, DraftLimits.MATERIAL_QUANTITY_HUNDREDTHS)))
                append(",\"unit\":")
                // The approved own-unit formatting happens before freezing, never on retry.
                appendJsonString(trimReportWhitespace(material.unit))
                append('}')
            }
            append("]}")
        }
        append("],\"officeMessage\":")
        appendJsonString(content.officeMessage)
        append('}')
    }
    val body = json.toByteArray(Charsets.UTF_8)
    return if (body.size <= DraftLimits.REPORT_BYTES) DraftFreezeResult.Ready(body) else DraftFreezeResult.TooLarge
}

/** Match JSON.stringify escaping; valid surrogate pairs remain ordinary UTF-8. */
private fun StringBuilder.appendJsonString(value: String) {
    append('"')
    for (character in value) {
        when (character) {
            '"' -> append("\\\"")
            '\\' -> append("\\\\")
            '\b' -> append("\\b")
            '\u000C' -> append("\\f")
            '\n' -> append("\\n")
            '\r' -> append("\\r")
            '\t' -> append("\\t")
            in '\u0000'..'\u001F' -> {
                append("\\u00")
                append("0123456789abcdef"[character.code ushr 4])
                append("0123456789abcdef"[character.code and 15])
            }
            else -> append(character)
        }
    }
    append('"')
}
