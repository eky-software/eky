package fi.eky.workreports.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DraftReviewTest {
    @Test
    fun hoursUseExactHundredthsForCommaAndPoint() {
        val entries = listOf("7,25", "7.5", "5,25").map { workHours ->
            DraftEntry(workDate = "2026-01-12", workHours = workHours)
        }
        val review = reviewDraft(report.copy(entries = entries))
        assertEquals(2_000L, review.totalWorkHoursHundredths)
        assertTrue(review.issues.isEmpty())
    }

    @Test
    fun incompleteOrOutOfRangeHoursDoNotProduceAMisleadingTotal() {
        for (input in listOf("0", "-1", "7,", "7,251", "24.01", "9223372036854775808")) {
            val entry = DraftEntry(workDate = "2026-01-12", workHours = input)
            val review = reviewDraft(report.copy(entries = listOf(entry)))
            assertNull(review.totalWorkHoursHundredths)
            assertEquals(DraftIssue(DraftIssueKind.WORK_HOURS, 0), review.issues.single())
        }
    }

    @Test
    fun sameNameAndUnitAreCombinedWithoutIntOverflow() {
        val material = DraftMaterial("Tarvike", "999999,99", " m² ")
        val entry = DraftEntry(workDate = "2026-01-12", materials = List(500) { material })
        val review = reviewDraft(report.copy(entries = listOf(entry)))
        assertEquals(500L, review.materialRowCount)
        assertEquals(DraftMaterialTotal("Tarvike", "m²", 49_999_999_500), review.materialTotals?.single())
        assertTrue(review.issues.isEmpty())
    }

    @Test
    fun whitespaceAndInvalidUnicodeAreDistinguishedFromMessageOnly() {
        assertTrue(reviewDraft(report.copy(officeMessage = "Valmis.\nTyö tarkistettu.")).issues.isEmpty())
        assertEquals(
            DraftIssueKind.REPORT_EMPTY,
            reviewDraft(report.copy(officeMessage = "\uFEFF\u0085\u00A0")).issues.single().kind,
        )
        val invalid = report.copy(
            authorName = "\uD800",
            entries = listOf(DraftEntry(workDate = "2026-02-29", description = "Työn kuvaus")),
        )
        assertEquals(setOf(DraftIssueKind.AUTHOR_NAME, DraftIssueKind.WORK_DATE), reviewDraft(invalid).issues.map { it.kind }.toSet())
    }

    private companion object {
        val report = DraftContent(title = "Raportti", site = DraftSite(name = "Työkohde"))
    }
}
