package fi.eky.workreports.domain

import java.util.UUID
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FrozenWorkReportTest {
    @Test
    fun bathroomFixtureKeepsAllThreeDaysFiveMaterialsAndTwoThousandHundredths() {
        val content = DraftContent(
            title = "Kylppärityö Esimerkkikuja 12 A 1",
            authorName = "Esimerkkitekijä",
            site = DraftSite("Asunto A 1, kylpyhuone", "Esimerkkikuja 12 A 1", "Asunto Oy Mallipiha"),
            entries = listOf(
                DraftEntry("2026-01-12", "Pohjatyöt ja lattian tasoitus", "4", listOf(
                    DraftMaterial("Tasoitelaasti", "5", "kg"),
                    DraftMaterial("Suojamuovi", "3", "m"),
                )),
                DraftEntry("2026-01-13", "Vedeneristys", "8", listOf(
                    DraftMaterial("Vedeneriste", "4,5", "l"),
                    DraftMaterial("Suojamuovi", "2", "m"),
                )),
                DraftEntry("2026-01-14", "Laatoitus", "8", listOf(
                    DraftMaterial("Kiinnityslaasti", "10", "kg"),
                )),
            ),
            officeMessage = "Asiakas toimitti laatat itse.\nSovittiin, että ylimääräiset laatat jätetään asiakkaalle.",
        )
        // Same ordered content as the shared relay bathroom.json fixture.
        val expected = """{"schemaVersion":1,"reportId":"2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d","authorName":"Esimerkkitekijä","title":"Kylppärityö Esimerkkikuja 12 A 1","site":{"name":"Asunto A 1, kylpyhuone","address":"Esimerkkikuja 12 A 1","organizationName":"Asunto Oy Mallipiha"},"entries":[{"workDate":"2026-01-12","description":"Pohjatyöt ja lattian tasoitus","workHoursHundredths":400,"materials":[{"name":"Tasoitelaasti","quantityHundredths":500,"unit":"kg"},{"name":"Suojamuovi","quantityHundredths":300,"unit":"m"}]},{"workDate":"2026-01-13","description":"Vedeneristys","workHoursHundredths":800,"materials":[{"name":"Vedeneriste","quantityHundredths":450,"unit":"l"},{"name":"Suojamuovi","quantityHundredths":200,"unit":"m"}]},{"workDate":"2026-01-14","description":"Laatoitus","workHoursHundredths":800,"materials":[{"name":"Kiinnityslaasti","quantityHundredths":1000,"unit":"kg"}]}],"officeMessage":"Asiakas toimitti laatat itse.\nSovittiin, että ylimääräiset laatat jätetään asiakkaalle."}"""
        assertArrayEquals(expected.toByteArray(Charsets.UTF_8), ready(content, bathroomId))
        assertEquals(2_000L, reviewDraft(content).totalWorkHoursHundredths)
        assertEquals(5L, reviewDraft(content).materialRowCount)
    }

    @Test
    fun messageFixtureHasItsOwnIdAndNoIdentityOrReceiptFields() {
        val content = DraftContent(
            title = "Ilmoitus työn valmistumisesta",
            authorName = "\uFEFF\u0085\u00A0",
            site = DraftSite(name = "Esimerkkikohde B"),
            officeMessage = "Työ on valmis. Asiakas toimitti laatat itse.",
        )
        val json = ready(content, messageId).toString(Charsets.UTF_8)
        assertEquals(
            """{"schemaVersion":1,"reportId":"4160b67e-709b-4616-a752-c9959077301a","title":"Ilmoitus työn valmistumisesta","site":{"name":"Esimerkkikohde B","address":"","organizationName":""},"entries":[],"officeMessage":"Työ on valmis. Asiakas toimitti laatat itse."}""",
            json,
        )
        for (field in listOf("authorName", "submittedByUid", "cloudCompanyId", "receipt", "cloudReceivedAt")) {
            assertFalse(field, json.contains("\"$field\":"))
        }
    }

    @Test
    fun escapingMatchesEcmaScriptAndPreservesOrdinaryUnicodeWithoutNormalization() {
        val content = message.copy(
            authorName = "  Äiti 😀  ",
            officeMessage = "\"\\/\b\u000C\n\r\t\u0000\u0001\u000B\u001F Ää e\u0301 😀 \u2028\u2029",
        )
        val json = ready(content).toString(Charsets.UTF_8)
        assertTrue(json.contains("\"authorName\":\"  Äiti 😀  \""))
        val escaped = "\\\"\\\\/\\b\\f\\n\\r\\t\\u0000\\u0001\\u000b\\u001f Ää e\u0301 😀 \u2028\u2029"
        assertTrue(json.endsWith("\"officeMessage\":\"$escaped\"}"))
        val plainSlash = ready(content.copy(officeMessage = "A/B")).toString(Charsets.UTF_8)
        assertTrue(plainSlash.endsWith("\"officeMessage\":\"A/B\"}"))
        assertFalse(json.contains("\\u2028"))
        assertFalse(json.contains("\\ud83d"))
    }

    @Test
    fun decimalTextBecomesExactIntegersAndOnlyOwnUnitFormattingTrimsText() {
        val content = message.copy(entries = listOf(
            DraftEntry("2026-01-12", "  Kuvaus  ", "\uFEFF7,25\u0085", listOf(
                DraftMaterial("  Tarvike  ", "999999.99", "\u00A0m²\uFEFF"),
            )),
            DraftEntry("2026-01-12", "", "0.01"),
            DraftEntry("2026-01-13", "", "24,00"),
            DraftEntry("2026-01-14", "Työvaihe", "\uFEFF\u0085"),
        ))
        val json = ready(content).toString(Charsets.UTF_8)
        assertTrue(json.contains("\"description\":\"  Kuvaus  \",\"workHoursHundredths\":725"))
        assertTrue(json.contains("\"name\":\"  Tarvike  \",\"quantityHundredths\":99999999,\"unit\":\"m²\""))
        assertTrue(json.contains("\"workHoursHundredths\":1,"))
        assertTrue(json.contains("\"workHoursHundredths\":2400,"))
        assertTrue(json.contains("\"description\":\"Työvaihe\",\"materials\":[]"))
    }

    @Test
    fun allC0ControlsUseTheCompactVersionOneEscapes() {
        val controls = (0..31).map(Int::toChar).joinToString("")
        val expected = "\\u0000\\u0001\\u0002\\u0003\\u0004\\u0005\\u0006\\u0007\\b\\t\\n\\u000b\\f\\r\\u000e\\u000f" +
            "\\u0010\\u0011\\u0012\\u0013\\u0014\\u0015\\u0016\\u0017\\u0018\\u0019\\u001a\\u001b\\u001c\\u001d\\u001e\\u001f"
        val json = ready(message.copy(officeMessage = "Viesti$controls")).toString(Charsets.UTF_8)
        assertTrue(json.endsWith("\"officeMessage\":\"Viesti$expected\"}"))
    }

    @Test
    fun invalidDraftFieldsNumbersUnicodeAndRowCountsAreRejectedBeforeFreezing() {
        val validEntry = DraftEntry("2026-01-12", workHours = "1")
        val invalid = listOf(
            message.copy(title = "\uFEFF\u0085"),
            message.copy(title = "x".repeat(201)),
            message.copy(title = "\uD800"),
            message.copy(site = DraftSite()),
            message.copy(site = DraftSite(address = "x".repeat(501))),
            message.copy(site = DraftSite(name = "Kohde", organizationName = "\uDC00")),
            message.copy(authorName = "x".repeat(201)),
            message.copy(authorName = "Nimi\nToinen"),
            message.copy(authorName = "Nimi\u2028Toinen"),
            message.copy(authorName = "\uD800"),
            message.copy(officeMessage = "\uFEFF\u0085"),
            message.copy(officeMessage = "x".repeat(10_001)),
            message.copy(entries = listOf(DraftEntry("2026-02-29", description = "Työ"))),
            message.copy(entries = listOf(DraftEntry("2026-01-12"))),
            message.copy(entries = List(201) { validEntry }),
            message.copy(entries = listOf(validEntry.copy(description = "x".repeat(5_001)))),
            message.copy(entries = listOf(validEntry.copy(materials = List(501) { DraftMaterial("Tarvike", "1", "m") }))),
        )
        for (content in invalid) assertEquals(DraftFreezeResult.Invalid, freezeWorkReport(bathroomId, content))
        for (hours in listOf("0", "-1", "0.001", "24.01", "1e1", "9223372036854775808")) {
            assertEquals(hours, DraftFreezeResult.Invalid, freezeWorkReport(bathroomId, message.copy(entries = listOf(validEntry.copy(workHours = hours)))))
        }
        for (material in listOf(
            DraftMaterial("", "1", "m"),
            DraftMaterial("x".repeat(5_001), "1", "m"),
            DraftMaterial("Tarvike", "0", "m"),
            DraftMaterial("Tarvike", "1000000", "m"),
            DraftMaterial("Tarvike", "1.001", "m"),
            DraftMaterial("Tarvike", "1", "a".repeat(9)),
            DraftMaterial("Tarvike", "1", "m / h"),
            DraftMaterial("Tarvike", "1", "\uD800"),
        )) {
            assertEquals(DraftFreezeResult.Invalid, freezeWorkReport(bathroomId, message.copy(entries = listOf(validEntry.copy(materials = listOf(material))))))
        }
    }

    @Test
    fun uuidMustBeVersionFourWithTheRfcVariant() {
        for (id in listOf(
            "2b6eaa52-7b44-1ee1-9af9-1dbdbce5ac1d",
            "2b6eaa52-7b44-4ee1-7af9-1dbdbce5ac1d",
        )) assertEquals(DraftFreezeResult.Invalid, freezeWorkReport(UUID.fromString(id), message))
    }

    @Test
    fun validFieldAndRowLimitsAreStillAccepted() {
        val material = DraftMaterial("x".repeat(5_000), "0.01", "a".repeat(8))
        assertTrue(freezeWorkReport(bathroomId, message.copy(
            title = "x".repeat(200), authorName = "x".repeat(200),
            site = DraftSite("x".repeat(500), "x".repeat(500), "x".repeat(500)),
            entries = listOf(DraftEntry("2024-02-29", "x".repeat(5_000), "24", listOf(material))),
            officeMessage = "x".repeat(10_000),
        )) is DraftFreezeResult.Ready)
        val entries = List(200) { index -> DraftEntry(
            "2026-01-12", "Työ", materials = List(if (index < 100) 3 else 2) {
                DraftMaterial("Tarvike", "1", "m")
            },
        ) }
        assertTrue(freezeWorkReport(bathroomId, message.copy(entries = entries)) is DraftFreezeResult.Ready)
    }

    @Test
    fun actualUtf8BodyAcceptsOneBelowAndAtTheLimitAndRejectsOneAbove() {
        for (size in listOf(DraftLimits.REPORT_BYTES - 1, DraftLimits.REPORT_BYTES)) {
            assertEquals(size, ready(sizedReport(size)).size)
        }
        assertEquals(DraftFreezeResult.TooLarge, freezeWorkReport(bathroomId, sizedReport(DraftLimits.REPORT_BYTES + 1)))
    }

    @Test
    fun jsonEscapingAndMultibyteCharactersCountTowardTheSameBodyLimit() {
        val base = sizedReport(DraftLimits.REPORT_BYTES)
        val exact = base.copy(officeMessage = base.officeMessage.dropLast(4) + "😀")
        assertEquals(DraftLimits.REPORT_BYTES, ready(exact).size)
        val escaped = base.copy(officeMessage = base.officeMessage.dropLast(6) + "\u0000")
        assertEquals(DraftLimits.REPORT_BYTES, ready(escaped).size)
        assertEquals(DraftFreezeResult.TooLarge, freezeWorkReport(bathroomId, exact.copy(officeMessage = exact.officeMessage + "x")))
        assertEquals(DraftFreezeResult.TooLarge, freezeWorkReport(bathroomId, escaped.copy(officeMessage = escaped.officeMessage + "x")))
    }

    private fun sizedReport(bytes: Int): DraftContent {
        val content = message.copy(entries = List(52) { DraftEntry("2026-01-12", "x".repeat(4_900)) }, officeMessage = "")
        val missing = bytes - ready(content).size
        assertTrue(missing in 1..DraftLimits.OFFICE_MESSAGE)
        return content.copy(officeMessage = "x".repeat(missing))
    }

    private fun ready(content: DraftContent, id: UUID = bathroomId): ByteArray {
        val result = freezeWorkReport(id, content)
        assertTrue("Expected a valid bounded payload, got $result", result is DraftFreezeResult.Ready)
        return (result as DraftFreezeResult.Ready).body
    }

    private companion object {
        val bathroomId: UUID = UUID.fromString("2b6eaa52-7b44-4ee1-9af9-1dbdbce5ac1d")
        val messageId: UUID = UUID.fromString("4160b67e-709b-4616-a752-c9959077301a")
        val message = DraftContent(title = "Raportti", site = DraftSite(name = "Kohde"), officeMessage = "Viesti toimistolle")
    }
}
