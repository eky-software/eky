package fi.eky.workreports.data.local

import androidx.room.Dao
import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Update

@Entity(
    tableName = "report_outbox",
    foreignKeys = [ForeignKey(
        entity = DraftRow::class,
        parentColumns = ["reportId"],
        childColumns = ["reportId"],
        onDelete = ForeignKey.RESTRICT,
    )],
    indices = [Index(value = ["reportId"], unique = true)],
)
internal data class OutboxRow(
    @PrimaryKey val queueId: String,
    val reportId: String,
    val body: ByteArray,
    val state: String,
    val stateVersion: Long,
    val attempts: Int,
    val nextAttemptAt: Long? = null,
    val lastAttemptAt: Long? = null,
    val companyWaitUntil: Long? = null,
    val cloudReceivedAt: String? = null,
    val failure: String? = null,
)

@Entity(tableName = "report_outbox_clock")
internal data class OutboxClockRow(
    @PrimaryKey val id: Int = 0,
    val epoch: String,
    val elapsedMillis: Long,
    val queueMillis: Long,
)

@Dao
internal interface OutboxDao {
    @Query("SELECT * FROM report_outbox_clock WHERE id = 0")
    fun clock(): OutboxClockRow?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun saveClock(row: OutboxClockRow)

    @Query("""
        UPDATE report_outbox
        SET lastAttemptAt = CASE WHEN lastAttemptAt IS NOT NULL THEN 0 END,
            nextAttemptAt = CASE WHEN nextAttemptAt IS NOT NULL THEN :maxRetryMillis END,
            companyWaitUntil = CASE WHEN companyWaitUntil IS NOT NULL THEN :maxCompanyWaitMillis END
        WHERE lastAttemptAt IS NOT NULL OR nextAttemptAt IS NOT NULL OR companyWaitUntil IS NOT NULL
    """)
    fun rebaseLegacyDeadlines(maxRetryMillis: Long, maxCompanyWaitMillis: Long)

    @Query("SELECT * FROM report_outbox WHERE reportId = :reportId")
    fun find(reportId: String): OutboxRow?

    @Query("""
        SELECT report_outbox.queueId
        FROM report_outbox JOIN drafts ON report_outbox.reportId = drafts.reportId
        WHERE $DRAFT_BINDING AND report_outbox.state IN (:sendableStates)
        ORDER BY report_outbox.rowid
    """)
    fun pendingQueueIds(
        environmentId: String,
        firebaseProjectId: String,
        uid: String,
        cloudCompanyId: String,
        sendableStates: List<String>,
    ): List<String>

    @Query("""
        SELECT report_outbox.reportId
        FROM report_outbox JOIN drafts ON report_outbox.reportId = drafts.reportId
        WHERE $DRAFT_BINDING AND report_outbox.queueId = :queueId
    """)
    fun reportIdForQueue(
        environmentId: String,
        firebaseProjectId: String,
        uid: String,
        cloudCompanyId: String,
        queueId: String,
    ): String?

    @Query("""
        SELECT EXISTS (
            SELECT 1 FROM report_outbox JOIN drafts ON report_outbox.reportId = drafts.reportId
            WHERE $DRAFT_BINDING AND report_outbox.state = :actionRequiredState
                AND report_outbox.failure IN (:identityFailures)
        )
    """)
    fun hasIdentityBlock(
        environmentId: String,
        firebaseProjectId: String,
        uid: String,
        cloudCompanyId: String,
        actionRequiredState: String,
        identityFailures: List<String>,
    ): Boolean

    @Query("""
        UPDATE report_outbox SET state = :queuedState, failure = NULL, stateVersion = stateVersion + 1
        WHERE reportId IN (SELECT reportId FROM drafts WHERE $DRAFT_BINDING)
            AND state = :actionRequiredState AND failure = :authenticationFailure
    """)
    fun releaseAuthenticationBlocks(
        environmentId: String,
        firebaseProjectId: String,
        uid: String,
        cloudCompanyId: String,
        actionRequiredState: String,
        authenticationFailure: String,
        queuedState: String,
    )

    @Query("SELECT MAX(lastAttemptAt) FROM report_outbox")
    fun lastPostStartedAt(): Long?

    @Query("""
        SELECT MAX(companyWaitUntil)
        FROM report_outbox JOIN drafts ON report_outbox.reportId = drafts.reportId
        WHERE environmentId = :environmentId AND firebaseProjectId = :projectId AND cloudCompanyId = :companyId
    """)
    fun companyWaitUntil(environmentId: String, projectId: String, companyId: String): Long?

    @Insert
    fun insert(row: OutboxRow)

    @Update
    fun update(row: OutboxRow)
}
