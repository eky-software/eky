package fi.eky.workreports.data.local

import android.content.Context
import androidx.room.AutoMigration
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.Insert
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Update
import fi.eky.workreports.application.DraftDeliveryState
import fi.eky.workreports.application.DraftListItem
import kotlinx.coroutines.flow.Flow

@Entity(
    tableName = "drafts",
    indices = [Index(value = ["environmentId", "firebaseProjectId", "uid", "cloudCompanyId"])],
)
internal data class DraftRow(
    @PrimaryKey val reportId: String,
    val environmentId: String,
    val firebaseProjectId: String,
    val uid: String,
    val cloudCompanyId: String,
    val revision: Long,
    val title: String,
    val authorName: String,
    val siteName: String,
    val siteAddress: String,
    val organizationName: String,
    val officeMessage: String,
)

@Entity(
    tableName = "draft_entries",
    primaryKeys = ["reportId", "position"],
    foreignKeys = [ForeignKey(
        entity = DraftRow::class,
        parentColumns = ["reportId"],
        childColumns = ["reportId"],
        onDelete = ForeignKey.CASCADE,
    )],
)
internal data class EntryRow(
    val reportId: String,
    val position: Int,
    val workDate: String,
    val description: String,
    val workHours: String,
)

@Entity(
    tableName = "draft_materials",
    primaryKeys = ["reportId", "entryPosition", "position"],
    foreignKeys = [ForeignKey(
        entity = EntryRow::class,
        parentColumns = ["reportId", "position"],
        childColumns = ["reportId", "entryPosition"],
        onDelete = ForeignKey.CASCADE,
    )],
)
internal data class MaterialRow(
    val reportId: String,
    val entryPosition: Int,
    val position: Int,
    val name: String,
    val quantity: String,
    val unit: String,
)

internal data class DraftListRow(
    val reportId: String,
    val title: String,
    val siteName: String,
    val siteAddress: String,
    val deliveryState: String?,
    val deliveryFailure: String?,
) {
    fun toListItem(): DraftListItem {
        val state = deliveryState?.let(DraftDeliveryState::fromStored)
        return DraftListItem(
            java.util.UUID.fromString(reportId), title, siteName, siteAddress,
            state, deliveryFailureFromStored(state, deliveryFailure),
        )
    }
}

internal const val DRAFT_BINDING = """
    environmentId = :environmentId AND firebaseProjectId = :firebaseProjectId
    AND uid = :uid AND cloudCompanyId = :cloudCompanyId
"""

private const val DRAFT_LIST_SQL = """
    SELECT drafts.reportId, title, siteName, siteAddress,
           report_outbox.state AS deliveryState, report_outbox.failure AS deliveryFailure
    FROM drafts LEFT JOIN report_outbox ON report_outbox.reportId = drafts.reportId
    WHERE $DRAFT_BINDING ORDER BY drafts.rowid DESC
"""

@Dao
internal interface DraftDao {
    @Query(DRAFT_LIST_SQL)
    fun list(environmentId: String, firebaseProjectId: String, uid: String, cloudCompanyId: String): List<DraftListRow>

    @Query(DRAFT_LIST_SQL)
    fun observeList(
        environmentId: String,
        firebaseProjectId: String,
        uid: String,
        cloudCompanyId: String,
    ): Flow<List<DraftListRow>>

    @Query("SELECT * FROM drafts WHERE reportId = :reportId AND " + DRAFT_BINDING)
    fun find(
        reportId: String,
        environmentId: String,
        firebaseProjectId: String,
        uid: String,
        cloudCompanyId: String,
    ): DraftRow?

    @Query("SELECT * FROM draft_entries WHERE reportId = :reportId ORDER BY position")
    fun entries(reportId: String): List<EntryRow>

    @Query("SELECT * FROM draft_materials WHERE reportId = :reportId ORDER BY entryPosition, position")
    fun materials(reportId: String): List<MaterialRow>

    @Insert
    fun insert(draft: DraftRow)

    @Update
    fun replace(draft: DraftRow)

    @Query("DELETE FROM draft_entries WHERE reportId = :reportId")
    fun deleteEntries(reportId: String)

    @Insert
    fun insertEntries(entries: List<EntryRow>)

    @Insert
    fun insertMaterials(materials: List<MaterialRow>)
}

@Database(
    entities = [DraftRow::class, EntryRow::class, MaterialRow::class, OutboxRow::class, OutboxClockRow::class],
    version = 3,
    autoMigrations = [AutoMigration(from = 1, to = 2), AutoMigration(from = 2, to = 3)],
)
internal abstract class DraftDatabase : RoomDatabase() {
    abstract fun drafts(): DraftDao
    abstract fun outbox(): OutboxDao

    companion object {
        @Volatile private var database: DraftDatabase? = null

        fun shared(context: Context): DraftDatabase =
            database ?: synchronized(this) {
                database ?: open(context).also { database = it }
            }

        fun open(context: Context): DraftDatabase =
            Room.databaseBuilder(context.applicationContext, DraftDatabase::class.java, "work-report-drafts.db").build()
    }
}
