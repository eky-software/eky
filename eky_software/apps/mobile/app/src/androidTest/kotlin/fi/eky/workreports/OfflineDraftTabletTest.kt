package fi.eky.workreports

import android.content.Intent
import android.os.Bundle
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextReplacement
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.util.UUID

class OfflineDraftTabletTest {
    @get:Rule
    val compose = createEmptyComposeRule()

    @Test
    fun createBathroomDraft() {
        val fixture = readFixture("bathroom")
        launch().use {
            awaitNode("no-drafts")
            createFromFixture(fixture)
            val reportId = assertBathroomSummary(fixture)
            publishReportId(reportId)
        }
    }

    @Test
    fun reopenAndContinueBathroomDraft() {
        val fixture = readFixture("bathroom")
        val expected = requiredArgument("wr01ReportId")
        val message = fixture.getString("officeMessage")
        launch().use {
            openFromList(expected)
            editorNode("review-draft").performClick()
            assertEquals(expected, assertBathroomSummary(fixture))

            compose.onNodeWithTag("back").performClick()
            editorNode("office-message").performTextReplacement("$message\nPaikallinen jatkomerkintä.")
            editorNode("review-draft").performClick()
            assertEquals(expected, reviewId())
            reviewText("$message\nPaikallinen jatkomerkintä.")
        }
    }

    @Test
    fun createMessageOnlyDraft() {
        val fixture = readFixture("message")
        launch().use {
            createFromFixture(fixture)
            val id = assertMessageSummary(fixture)
            assertNotEquals(requiredArgument("wr01ReportId"), id)
            publishReportId(id)
        }
    }

    @Test
    fun reopenMessageAndCheckBindingIsolation() {
        val messageId = requiredArgument("wr01MessageId")
        val bathroomId = requiredArgument("wr01ReportId")
        for (binding in listOf("other-worker", "other-company")) {
            launch(binding).use {
                awaitNode("no-drafts")
                compose.onNodeWithTag("draft-row-$bathroomId").assertDoesNotExist()
                compose.onNodeWithTag("draft-row-$messageId").assertDoesNotExist()
            }
        }

        launch().use {
            awaitNode("draft-row-$bathroomId")
            openFromList(messageId)
            editorNode("review-draft").performClick()
            assertEquals(messageId, assertMessageSummary(readFixture("message")))
        }
    }

    private fun openFromList(reportId: String) {
        awaitNode("draft-row-$reportId").performClick()
        awaitNode("editor-scroll")
    }

    private fun createFromFixture(fixture: JSONObject) {
        val create = hasTestTag("new-draft") and isEnabled()
        compose.waitUntil(10_000) { compose.onAllNodes(create).fetchSemanticsNodes().isNotEmpty() }
        compose.onNode(create).performClick()
        editorNode("report-title").performTextReplacement(fixture.getString("title"))
        if (fixture.has("authorName")) {
            editorNode("report-author").performTextReplacement(fixture.getString("authorName"))
        }
        val site = fixture.getJSONObject("site")
        editorNode("site-name").performTextReplacement(site.getString("name"))
        if (site.has("address")) editorNode("site-address").performTextReplacement(site.getString("address"))
        if (site.has("organizationName")) {
            editorNode("site-organization").performTextReplacement(site.getString("organizationName"))
        }
        val entries = fixture.getJSONArray("entries")
        for (index in 0 until entries.length()) {
            val entry = entries.getJSONObject(index)
            val tag = "entry-$index"
            editorNode("add-entry").performClick()
            editorNode("$tag-date").performTextReplacement(entry.getString("workDate"))
            editorNode("$tag-description").performTextReplacement(entry.getString("description"))
            editorNode("$tag-hours").performTextReplacement(inputHundredths(entry.getInt("workHoursHundredths")))
            val materials = entry.getJSONArray("materials")
            for (materialIndex in 0 until materials.length()) {
                val material = materials.getJSONObject(materialIndex)
                editorNode("$tag-add-material").performClick()
                val materialTag = "$tag-material-$materialIndex"
                editorNode("$materialTag-name").performTextReplacement(material.getString("name"))
                editorNode("$materialTag-quantity").performTextReplacement(inputHundredths(material.getInt("quantityHundredths")))
                editorNode("$materialTag-unit").performTextReplacement(material.getString("unit"))
            }
            editorNode(tag).performClick()
        }
        editorNode("office-message").performTextReplacement(fixture.getString("officeMessage"))
        // Navigate immediately after typing. The requested summary must wait for the save.
        editorNode("review-draft").performClick()
    }

    private fun assertBathroomSummary(fixture: JSONObject): String {
        val reportId = reviewId()
        reviewNode("review-hours").assertTextEquals("Yhteensä 20 h")
        reviewNode("review-material-count").assertTextEquals("Tarvikerivejä 5")
        reviewText("2026-01-12–2026-01-14")
        reviewText("Suojamuovi · 5 m")
        val entries = fixture.getJSONArray("entries")
        for (index in 0 until entries.length()) {
            val entry = entries.getJSONObject(index)
            reviewText(entry.getString("workDate"))
            reviewText("Työn kuvaus: ${entry.getString("description")}")
            val materials = entry.getJSONArray("materials")
            for (i in 0 until materials.length()) {
                val material = materials.getJSONObject(i)
                reviewText("${material.getString("name")} · ${inputHundredths(material.getInt("quantityHundredths"))} ${material.getString("unit")}")
            }
        }
        reviewText(fixture.getString("officeMessage"))
        return reportId
    }

    private fun assertMessageSummary(fixture: JSONObject): String {
        val id = reviewId()
        reviewNode("review-hours").assertTextEquals("Yhteensä 0 h")
        reviewNode("review-material-count").assertTextEquals("Tarvikerivejä 0")
        reviewText(fixture.getString("officeMessage"))
        assertFalse(compose.onAllNodes(hasText("Täydennettävät tiedot")).fetchSemanticsNodes().isNotEmpty())
        return id
    }

    private fun reviewId(): String {
        val id = reviewNode("review-report-id").fetchSemanticsNode().config[SemanticsProperties.Text].single().text
        val uuid = UUID.fromString(id)
        assertEquals(4, uuid.version())
        assertEquals(id, uuid.toString())
        return id
    }

    private fun editorNode(tag: String) = scrollToTag("editor-scroll", tag)

    private fun reviewNode(tag: String) = scrollToTag("review-scroll", tag)

    private fun scrollToTag(list: String, tag: String): androidx.compose.ui.test.SemanticsNodeInteraction {
        awaitNode(list).performScrollToNode(hasTestTag(tag))
        return compose.onNodeWithTag(tag)
    }

    private fun reviewText(text: String) {
        awaitNode("review-scroll").performScrollToNode(hasText(text))
        assertTrue(compose.onAllNodes(hasText(text)).fetchSemanticsNodes().isNotEmpty())
    }

    private fun awaitNode(tag: String): androidx.compose.ui.test.SemanticsNodeInteraction {
        compose.waitUntil(10_000) { compose.onAllNodes(hasTestTag(tag)).fetchSemanticsNodes().isNotEmpty() }
        return compose.onNodeWithTag(tag)
    }

    private fun launch(binding: String? = null): ActivityScenario<OfflineExperimentActivity> {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val intent = Intent(context, OfflineExperimentActivity::class.java)
        if (binding != null) intent.putExtra("fi.eky.workreports.offline.TEST_BINDING", binding)
        return ActivityScenario.launch(intent)
    }

    private fun readFixture(name: String): JSONObject {
        val testContext = InstrumentationRegistry.getInstrumentation().context
        return JSONObject(testContext.assets.open("$name.json").bufferedReader().use { it.readText() })
    }

    private fun publishReportId(value: String) {
        val status = Bundle().apply { putString("wr01CreatedId", value) }
        InstrumentationRegistry.getInstrumentation().sendStatus(0, status)
    }

    private fun requiredArgument(key: String): String =
        checkNotNull(InstrumentationRegistry.getArguments().getString(key))

    private fun inputHundredths(value: Int): String {
        val fraction = (value % 100).toString().padStart(2, '0').trimEnd('0')
        return if (fraction.isEmpty()) (value / 100).toString() else "${value / 100},$fraction"
    }
}
