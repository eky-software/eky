package fi.eky.workreports

import android.app.Instrumentation
import fi.eky.workreports.domain.DraftContent
import fi.eky.workreports.domain.DraftEntry
import fi.eky.workreports.domain.DraftMaterial
import fi.eky.workreports.domain.DraftSite
import org.json.JSONObject

internal fun Instrumentation.workReportFixture(name: String): DraftContent {
    val json = JSONObject(context.assets.open("$name.json").bufferedReader().use { it.readText() })
    val site = json.getJSONObject("site")
    val entries = json.getJSONArray("entries")
    return DraftContent(
        title = json.getString("title"),
        authorName = json.optString("authorName"),
        site = DraftSite(site.optString("name"), site.optString("address"), site.optString("organizationName")),
        entries = List(entries.length()) { index ->
            val entry = entries.getJSONObject(index)
            val materials = entry.getJSONArray("materials")
            DraftEntry(
                workDate = entry.getString("workDate"),
                description = entry.optString("description"),
                workHours = decimal(entry.getInt("workHoursHundredths")),
                materials = List(materials.length()) { materialIndex ->
                    val material = materials.getJSONObject(materialIndex)
                    DraftMaterial(material.getString("name"), decimal(material.getInt("quantityHundredths")), material.getString("unit"))
                },
            )
        },
        officeMessage = json.getString("officeMessage"),
    )
}

private fun decimal(hundredths: Int): String =
    "${hundredths / 100},${(hundredths % 100).toString().padStart(2, '0')}"
