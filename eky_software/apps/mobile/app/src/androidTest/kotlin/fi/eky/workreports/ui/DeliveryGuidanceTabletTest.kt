package fi.eky.workreports.ui

import androidx.activity.compose.setContent
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.room.Room
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import fi.eky.workreports.OfflineExperimentActivity
import fi.eky.workreports.R
import fi.eky.workreports.application.DeliveryAttemptResult
import fi.eky.workreports.application.DeliveryFailure
import fi.eky.workreports.application.DraftDeliveryState
import fi.eky.workreports.application.SubmitDraftResult
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportDrafts
import fi.eky.workreports.application.WorkReportOutbox
import fi.eky.workreports.data.local.DraftDatabase
import fi.eky.workreports.data.local.OutboxClock
import fi.eky.workreports.data.local.OutboxClockReading
import fi.eky.workreports.data.local.RoomDraftStore
import fi.eky.workreports.data.local.RoomWorkReportQueue
import fi.eky.workreports.domain.DraftContent
import fi.eky.workreports.domain.DraftSite
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

class DeliveryGuidanceTabletTest {
    @get:Rule
    val compose = createEmptyComposeRule()

    @Test
    fun listAndLockedReviewShowDifferentInstructionsForSignInAndUnavailableAccount() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val binding = VerifiedDraftBinding("guidance-test", "test-project", "test-worker", "test-company")
        val database = Room.inMemoryDatabaseBuilder(context, DraftDatabase::class.java).build()
        try {
            var elapsed = 0L
            val drafts = WorkReportDrafts(binding, RoomDraftStore(database))
            val queue = RoomWorkReportQueue(database, OutboxClock { OutboxClockReading("test", elapsed) })
            val outbox = WorkReportOutbox(binding, queue)
            val cases = listOf(
                DeliveryFailure.AUTHENTICATION to R.string.delivery_action_sign_in,
                DeliveryFailure.ACCOUNT_UNAVAILABLE to R.string.delivery_action_account_unavailable,
            )
            // Prepare the attempts before introducing a binding-wide identity block.
            val claims = cases.map {
                val draft = drafts.create()
                val content = DraftContent(title = "Synteettinen raportti", site = DraftSite(name = "Testikohde"),
                    officeMessage = "Synteettinen viesti")
                val saved = checkNotNull(drafts.save(draft.reportId, draft.revision, content))
                assertTrue(outbox.queue(saved) is SubmitDraftResult.Locked)
                val claim = checkNotNull(queue.claim(binding, saved.reportId))
                elapsed += 7_000
                claim
            }
            val reports = claims.zip(cases) { claim, (failure, guidance) ->
                queue.finish(binding, claim, DeliveryAttemptResult.ActionRequired(failure))
                assertEquals(DraftDeliveryState.ACTION_REQUIRED, queue.read(binding, claim.reportId)?.state)
                claim.reportId to context.getString(guidance)
            }

            ActivityScenario.launch(OfflineExperimentActivity::class.java).use { scenario ->
                scenario.onActivity { activity ->
                    activity.setContent {
                        val model = viewModel(key = "delivery-guidance-test") { DraftViewModel(drafts, outbox) }
                        WorkReportsScreen(model)
                    }
                }
                for ((reportId, guidance) in reports) {
                    val tag = "draft-row-$reportId"
                    compose.waitUntil(10_000) { compose.onAllNodes(hasTestTag(tag)).fetchSemanticsNodes().isNotEmpty() }
                    compose.onNode(
                        hasText(guidance) and hasAnyAncestor(hasTestTag(tag)),
                        useUnmergedTree = true,
                    ).assertIsDisplayed()
                    compose.onNodeWithTag(tag).performClick()
                    compose.waitUntil(10_000) {
                        compose.onAllNodes(hasTestTag("review-scroll")).fetchSemanticsNodes().isNotEmpty()
                    }
                    compose.onNodeWithTag("delivery-state-action_required").assertIsDisplayed()
                    compose.onNodeWithTag("delivery-action").assertTextEquals(guidance)
                    compose.onNodeWithTag("submit-draft").assertDoesNotExist()
                    compose.onNodeWithTag("back").performClick()
                }
            }
        } finally {
            database.close()
        }
    }
}
