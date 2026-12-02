package fi.eky.workreports.pilot.access

import android.content.Context
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.pilot.auth.PilotFirebaseConfig

internal data class LocalDraftAccess(val binding: VerifiedDraftBinding, val canQueue: Boolean)

/** Device-private access for Room. The queue permission does not authorize HTTPS. */
internal class LocalPilotBinding(
    private val context: Context,
    private val config: PilotFirebaseConfig,
) {
    private val preferences
        get() = context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

    fun load(uid: String): LocalDraftAccess? = readSavedAccess(preferences.all, config, uid)

    fun save(binding: VerifiedDraftBinding, canQueue: Boolean): Boolean = preferences.edit()
        .putString(ENVIRONMENT, binding.environmentId)
        .putString(PROJECT, binding.firebaseProjectId)
        .putString(UID, binding.uid)
        .putString(COMPANY, binding.cloudCompanyId)
        .putBoolean(CAN_QUEUE, canQueue)
        .commit()

    fun clear(): Boolean {
        if (preferences.edit().clear().commit()) return true
        return context.deleteSharedPreferences(PREFERENCES)
    }

    companion object {
        private const val PREFERENCES = "pilot_draft_binding_v1"
        private const val ENVIRONMENT = "environment"
        private const val PROJECT = "project"
        private const val UID = "uid"
        private const val COMPANY = "company"
        private const val CAN_QUEUE = "canQueue"

        fun readSavedAccess(saved: Map<String, *>, config: PilotFirebaseConfig, uid: String): LocalDraftAccess? {
            val projectId = config.projectId
            if (uid.isBlank() || saved[UID] != uid || saved[PROJECT] != projectId ||
                saved[ENVIRONMENT] != projectId
            ) return null
            val company = saved[COMPANY] as? String ?: return null
            if (!config.acceptsCompany(company)) return null
            return LocalDraftAccess(
                VerifiedDraftBinding(projectId, projectId, uid, company),
                canQueue = saved[CAN_QUEUE] == true,
            )
        }
    }
}
