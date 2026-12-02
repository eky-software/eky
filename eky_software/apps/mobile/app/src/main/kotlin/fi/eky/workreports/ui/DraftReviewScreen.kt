package fi.eky.workreports.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import fi.eky.workreports.R
import fi.eky.workreports.domain.DraftContent
import fi.eky.workreports.domain.DraftIssue
import fi.eky.workreports.domain.DraftIssueKind
import fi.eky.workreports.domain.reviewDraft
import java.util.UUID

@Composable
internal fun DraftReviewScreen(
    content: DraftContent,
    reportId: UUID,
    modifier: Modifier = Modifier,
    submission: (@Composable () -> Unit)? = null,
) {
    val review = remember(content) { reviewDraft(content) }
    LazyColumn(
        modifier.fillMaxWidth().testTag("review-scroll"),
        contentPadding = PaddingValues(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            ReviewCard(content.title.ifBlank { stringResource(R.string.untitled) }) {
                Detail(R.string.author, content.authorName)
                Detail(R.string.site_name, content.site.name)
                Detail(R.string.site_address, content.site.address)
                Detail(R.string.site_organization, content.site.organizationName)
                Text(stringResource(R.string.report_identifier), style = MaterialTheme.typography.labelMedium)
                Text(reportId.toString(), Modifier.testTag("review-report-id"))
            }
        }
        item {
            ReviewCard(stringResource(R.string.report_totals)) {
                val firstDate = review.firstWorkDate
                val lastDate = review.lastWorkDate
                if (firstDate != null && lastDate != null) {
                    val date = if (firstDate == lastDate) firstDate.toString()
                    else stringResource(R.string.date_range, firstDate.toString(), lastDate.toString())
                    Text(date)
                }
                val hours = review.totalWorkHoursHundredths
                Text(
                    if (hours == null) stringResource(R.string.invalid_hours)
                    else stringResource(R.string.total_hours, hundredths(hours)),
                    Modifier.testTag("review-hours"),
                )
                Text(stringResource(R.string.material_count, review.materialRowCount), Modifier.testTag("review-material-count"))
                for (material in review.materialTotals.orEmpty()) {
                    Text(stringResource(R.string.material_detail, material.name, hundredths(material.quantityHundredths), material.unit))
                }
            }
        }
        if (review.issues.isNotEmpty()) {
            item {
                ReviewCard(stringResource(R.string.review_issues)) {
                    for (issue in review.issues) ReviewIssue(issue)
                }
            }
        }
        items(content.entries) { entry ->
            ReviewCard(entry.workDate.ifBlank { stringResource(R.string.work_date_missing) }) {
                Detail(R.string.description, entry.description)
                Detail(R.string.work_hours, entry.workHours)
                for (material in entry.materials) {
                    Text(stringResource(R.string.material_detail, material.name, material.quantity, material.unit))
                }
            }
        }
        item {
            ReviewCard(stringResource(R.string.office_message), Modifier.testTag("review-message")) {
                Text(content.officeMessage.ifBlank { stringResource(R.string.no_office_message) })
            }
        }
        if (submission != null) item { submission() }
    }
}

@Composable
private fun ReviewCard(title: String, modifier: Modifier = Modifier, body: @Composable ColumnScope.() -> Unit) {
    Card(modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            body()
        }
    }
}

@Composable
private fun Detail(label: Int, value: String) {
    if (value.isNotBlank()) Text(stringResource(R.string.label_and_value, stringResource(label), value))
}

@Composable
private fun ReviewIssue(issue: DraftIssue) {
    val labelId = when (issue.kind) {
        DraftIssueKind.TITLE -> R.string.issue_title
        DraftIssueKind.AUTHOR_NAME -> R.string.issue_author
        DraftIssueKind.SITE_MISSING -> R.string.issue_site_missing
        DraftIssueKind.SITE_NAME -> R.string.site_name
        DraftIssueKind.SITE_ADDRESS -> R.string.site_address
        DraftIssueKind.SITE_ORGANIZATION -> R.string.site_organization
        DraftIssueKind.OFFICE_MESSAGE -> R.string.office_message
        DraftIssueKind.REPORT_EMPTY -> R.string.issue_report_empty
        DraftIssueKind.TOO_MANY_ENTRIES -> R.string.issue_entry_limit
        DraftIssueKind.TOO_MANY_MATERIALS -> R.string.issue_material_limit
        DraftIssueKind.WORK_DATE -> R.string.issue_date
        DraftIssueKind.DESCRIPTION -> R.string.description
        DraftIssueKind.WORK_HOURS -> R.string.issue_hours
        DraftIssueKind.ENTRY_EMPTY -> R.string.issue_entry_empty
        DraftIssueKind.MATERIAL_NAME -> R.string.issue_material_name
        DraftIssueKind.MATERIAL_QUANTITY -> R.string.issue_quantity
        DraftIssueKind.MATERIAL_UNIT -> R.string.issue_unit
    }
    val label = stringResource(labelId)
    val entry = issue.entryIndex
    val material = issue.materialIndex
    Text(
        when {
            entry != null && material != null ->
                stringResource(R.string.material_issue, entry + 1, material + 1, label)
            entry != null -> stringResource(R.string.entry_issue, entry + 1, label)
            else -> label
        },
        color = MaterialTheme.colorScheme.error,
    )
}

private fun hundredths(value: Long): String {
    val whole = value / 100
    val fraction = (value % 100).toString().padStart(2, '0').trimEnd('0')
    return if (fraction.isEmpty()) whole.toString() else "$whole,$fraction"
}
