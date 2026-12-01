package fi.eky.workreports.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import fi.eky.workreports.R
import fi.eky.workreports.domain.DraftContent
import fi.eky.workreports.domain.DraftEntry
import fi.eky.workreports.domain.DraftLimits
import fi.eky.workreports.domain.DraftMaterial
import kotlinx.coroutines.launch
import java.time.LocalDate

@Composable
internal fun DraftEditor(model: DraftViewModel, modifier: Modifier = Modifier) {
    val content = model.content
    val enabled = model.canEdit
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    var expanded by rememberSaveable(model.reportId?.toString()) { mutableStateOf<Int?>(null) }
    val canAddMaterial = content.entries.sumOf { it.materials.size } < DraftLimits.MATERIAL_COUNT

    LazyColumn(
        modifier.fillMaxWidth().testTag("editor-scroll"),
        state = listState,
        contentPadding = PaddingValues(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item { DraftHeader(content, enabled, model::edit) }
        item { Text(stringResource(R.string.entries), style = MaterialTheme.typography.titleLarge) }
        itemsIndexed(content.entries) { index, entry ->
            EntryEditor(
                entry = entry,
                index = index,
                expanded = expanded == index,
                enabled = enabled,
                canAddMaterial = canAddMaterial,
                toggle = { expanded = if (expanded == index) null else index },
                change = { update ->
                    model.edit { draft ->
                        draft.copy(entries = draft.entries.withUpdated(index, update))
                    }
                },
                remove = {
                    expanded = null
                    model.edit { draft ->
                        draft.copy(entries = draft.entries.filterIndexed { position, _ -> position != index })
                    }
                },
            )
        }
        item {
            OutlinedButton(
                onClick = {
                    val index = model.content.entries.size
                    model.edit { it.copy(entries = it.entries + DraftEntry(LocalDate.now().toString())) }
                    expanded = index
                    scope.launch { listState.animateScrollToItem(index + 2) }
                },
                enabled = enabled && content.entries.size < DraftLimits.ENTRY_COUNT,
                modifier = Modifier.testTag("add-entry"),
            ) { Text(stringResource(R.string.add_entry)) }
        }
        item {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp)) {
                    DraftField(
                        R.string.office_message, content.officeMessage, DraftLimits.OFFICE_MESSAGE,
                        "office-message", enabled, singleLine = false,
                    ) { value -> model.edit { it.copy(officeMessage = value) } }
                    Text(stringResource(R.string.message_hint), style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        item {
            Button(
                onClick = model::review,
                enabled = enabled,
                modifier = Modifier.testTag("review-draft"),
            ) { Text(stringResource(R.string.review)) }
        }
    }
}

@Composable
private fun DraftHeader(content: DraftContent, enabled: Boolean, change: ((DraftContent) -> DraftContent) -> Unit) {
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(stringResource(R.string.site_details), style = MaterialTheme.typography.titleMedium)
            DraftField(R.string.author, content.authorName, DraftLimits.AUTHOR_NAME, "report-author", enabled) { value ->
                change { it.copy(authorName = value) }
            }
            DraftField(R.string.title, content.title, DraftLimits.TITLE, "report-title", enabled) { value ->
                change { it.copy(title = value) }
            }
            DraftField(R.string.site_name, content.site.name, DraftLimits.SITE_TEXT, "site-name", enabled) { value ->
                change { it.copy(site = it.site.copy(name = value)) }
            }
            DraftField(R.string.site_address, content.site.address, DraftLimits.SITE_TEXT, "site-address", enabled) { value ->
                change { it.copy(site = it.site.copy(address = value)) }
            }
            DraftField(R.string.site_organization, content.site.organizationName, DraftLimits.SITE_TEXT, "site-organization", enabled) { value ->
                change { it.copy(site = it.site.copy(organizationName = value)) }
            }
        }
    }
}

@Composable
private fun EntryEditor(
    entry: DraftEntry,
    index: Int,
    expanded: Boolean,
    enabled: Boolean,
    canAddMaterial: Boolean,
    toggle: () -> Unit,
    change: ((DraftEntry) -> DraftEntry) -> Unit,
    remove: () -> Unit,
) {
    val tag = "entry-$index"
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            val heading = entry.workDate.ifBlank { stringResource(R.string.entry_number, index + 1) }
            TextButton(
                onClick = toggle,
                modifier = Modifier.fillMaxWidth().testTag(tag),
            ) {
                Column(Modifier.fillMaxWidth()) {
                    Text(heading, style = MaterialTheme.typography.titleMedium)
                    if (entry.description.isNotBlank()) Text(entry.description, maxLines = 1)
                    if (entry.workHours.isNotBlank()) Text(stringResource(R.string.hours_value, entry.workHours))
                }
            }
            if (expanded) {
                DraftField(R.string.work_date, entry.workDate, 32, "$tag-date", enabled) { value ->
                    change { it.copy(workDate = value) }
                }
                DraftField(
                    R.string.description, entry.description, DraftLimits.DESCRIPTION, "$tag-description",
                    enabled, singleLine = false,
                ) { value -> change { it.copy(description = value) } }
                DraftField(
                    R.string.work_hours, entry.workHours, 32, "$tag-hours", enabled, keyboard = KeyboardType.Decimal,
                ) { value -> change { it.copy(workHours = value) } }
                entry.materials.forEachIndexed { materialIndex, material ->
                    MaterialEditor(
                        material, "$tag-material-$materialIndex", enabled,
                        change = { update ->
                            change { it.copy(materials = it.materials.withUpdated(materialIndex, update)) }
                        },
                        remove = {
                            change { current ->
                                current.copy(materials = current.materials.filterIndexed { position, _ -> position != materialIndex })
                            }
                        },
                    )
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = { change { it.copy(materials = it.materials + DraftMaterial()) } },
                        enabled = enabled && canAddMaterial,
                        modifier = Modifier.testTag("$tag-add-material"),
                    ) { Text(stringResource(R.string.add_material)) }
                    TextButton(onClick = remove, enabled = enabled) { Text(stringResource(R.string.remove_entry)) }
                }
            }
        }
    }
}

@Composable
private fun MaterialEditor(
    material: DraftMaterial,
    tag: String,
    enabled: Boolean,
    change: ((DraftMaterial) -> DraftMaterial) -> Unit,
    remove: () -> Unit,
) {
    var menuOpen by remember { mutableStateOf(false) }
    DraftField(R.string.material_name, material.name, DraftLimits.MATERIAL_NAME, "$tag-name", enabled) { value ->
        change { it.copy(name = value) }
    }
    DraftField(R.string.quantity, material.quantity, 32, "$tag-quantity", enabled, keyboard = KeyboardType.Decimal) { value ->
        change { it.copy(quantity = value) }
    }
    DraftField(R.string.unit, material.unit, DraftLimits.MATERIAL_UNIT, "$tag-unit", enabled) { value ->
        change { it.copy(unit = value) }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Box {
            TextButton(onClick = { menuOpen = true }, enabled = enabled) {
                Text(stringResource(R.string.select_unit))
            }
            DropdownMenu(expanded = menuOpen && enabled, onDismissRequest = { menuOpen = false }) {
                for (unit in listOf("h", "kpl", "pv", "km", "erä", "pak")) {
                    DropdownMenuItem(
                        text = { Text(unit) },
                        onClick = {
                            change { it.copy(unit = unit) }
                            menuOpen = false
                        },
                    )
                }
            }
        }
        TextButton(onClick = remove, enabled = enabled) { Text(stringResource(R.string.remove_material)) }
    }
}

@Composable
private fun DraftField(
    label: Int,
    value: String,
    maxLength: Int,
    tag: String,
    enabled: Boolean,
    singleLine: Boolean = true,
    keyboard: KeyboardType = KeyboardType.Text,
    onChange: (String) -> Unit,
) {
    var rejected by remember { mutableStateOf(false) }
    OutlinedTextField(
        value = value,
        onValueChange = { proposed ->
            rejected = proposed.length > maxLength
            if (!rejected) onChange(proposed)
        },
        label = { Text(stringResource(label)) },
        singleLine = singleLine,
        minLines = if (singleLine) 1 else 2,
        keyboardOptions = KeyboardOptions(keyboardType = keyboard),
        readOnly = !enabled,
        isError = rejected,
        supportingText = if (rejected) {
            { Text(stringResource(R.string.text_too_long, maxLength)) }
        } else null,
        modifier = Modifier.fillMaxWidth().testTag(tag),
    )
}

private fun <T> List<T>.withUpdated(position: Int, change: (T) -> T): List<T> =
    toMutableList().also { it[position] = change(it[position]) }
