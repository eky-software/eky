package fi.eky.workreports.background

import android.content.Context
import android.util.AtomicFile
import android.util.Base64
import fi.eky.workreports.application.DeliverySessionGuard
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.data.remote.EmulatorWorkReportTransport
import org.json.JSONException
import org.json.JSONObject
import org.json.JSONTokener
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.util.UUID
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow

internal data class EmulatorDeliverySessionKey(val binding: VerifiedDraftBinding, val generation: UUID)

internal class EmulatorDeliverySession(
    val key: EmulatorDeliverySessionKey,
    val transport: EmulatorWorkReportTransport,
    val guard: DeliverySessionGuard,
) {
    val binding: VerifiedDraftBinding get() = key.binding
}

/** Debug-only credentials for the loopback emulator. Room and WorkManager receive no credentials. */
internal object EmulatorDeliverySessions {
    private const val FILE_NAME = "wr02-emulator-delivery-session.json"
    private const val MAX_RECORD_BYTES = 12_288
    private const val SESSION_IO_FAILED = "Could not store the local emulator session."
    private const val PROJECT = EmulatorWorkReportTransport.DEMO_PROJECT
    private val gate = Any()
    private val uidPattern = Regex("[A-Za-z0-9_-]{1,128}")
    private val tokenPattern = Regex("([A-Za-z0-9_-]+)\\.([A-Za-z0-9_-]+)\\.")
    private val proofPattern = Regex("[A-Za-z0-9_-]{43}")
    private var pendingActivation: UUID? = null
    private val publishedKey = MutableStateFlow<EmulatorDeliverySessionKey?>(null)
    val activeKey = publishedKey.asStateFlow()

    fun activate(context: Context, uid: String, token: String, appProof: String): VerifiedDraftBinding {
        require(validCredential(uid, token, appProof)) { "Invalid synthetic emulator credentials." }
        val generation = synchronized(gate) { UUID.randomUUID().also { pendingActivation = it } }
        val transport = EmulatorWorkReportTransport(uid, token, appProof)
        val binding = transport.verifyBinding()
        require(binding.environmentId == PROJECT && binding.firebaseProjectId == PROJECT && binding.uid == uid)
        val record = JSONObject()
            .put("version", 1)
            .put("generation", generation.toString())
            .put("uid", uid)
            .put("company", binding.cloudCompanyId)
            .put("token", token)
            .put("appProof", appProof)
            .toString().toByteArray(Charsets.UTF_8)

        synchronized(gate) {
            check(pendingActivation == generation) { "Emulator session activation was superseded." }
            val file = sessionFile(context)
            writeRecord(file, record)
            val key = EmulatorDeliverySessionKey(binding, generation)
            check(readRecord(file)?.key == key) { SESSION_IO_FAILED }
            pendingActivation = null
            publishedKey.value = key
        }
        return binding
    }

    fun current(context: Context): EmulatorDeliverySession? = synchronized(gate) {
        val file = sessionFile(context)
        val record = readRecord(file)
        publishedKey.value = record?.key
        if (record == null) return@synchronized null
        val key = record.key
        val guard = object : DeliverySessionGuard {
            override fun <T> whenCurrent(action: () -> T): T? = synchronized(gate) {
                if (readRecord(file)?.key != key) null else action()
            }
        }
        EmulatorDeliverySession(key, EmulatorWorkReportTransport(key.binding.uid, record.token, record.appProof), guard)
    }

    fun clear(context: Context) = synchronized(gate) {
        pendingActivation = null
        val file = sessionFile(context)
        file.delete()
        check(listOf("", ".bak", ".new").none { File(file.baseFile.path + it).exists() }) {
            "Could not clear the local emulator session."
        }
        publishedKey.value = null
    }

    private fun sessionFile(context: Context) = AtomicFile(File(context.noBackupFilesDir, FILE_NAME))

    private fun writeRecord(file: AtomicFile, record: ByteArray) {
        check(record.size <= MAX_RECORD_BYTES) { SESSION_IO_FAILED }
        try {
            val stream = file.startWrite()
            try {
                stream.write(record)
            } catch (error: IOException) {
                file.failWrite(stream)
                throw error
            }
            file.finishWrite(stream)
        } catch (_: IOException) {
            error(SESSION_IO_FAILED)
        }
    }

    private fun readRecord(file: AtomicFile): StoredSession? {
        return try {
            file.openRead().use { stream ->
                val bytes = ByteArray(MAX_RECORD_BYTES + 1)
                var size = 0
                while (size < bytes.size) {
                    val count = stream.read(bytes, size, bytes.size - size)
                    if (count == -1) break
                    size += count
                }
                if (size == 0 || size > MAX_RECORD_BYTES) return null
                val json = decodeObject(bytes.copyOf(size)) ?: return null
                if (json.length() != 6 || json.opt("version") != 1) return null
                val encodedGeneration = json.opt("generation") as? String ?: return null
                val generation = UUID.fromString(encodedGeneration)
                if (generation.version() != 4 || generation.toString() != encodedGeneration) return null
                val uid = json.opt("uid") as? String ?: return null
                val company = json.opt("company") as? String ?: return null
                val token = json.opt("token") as? String ?: return null
                val appProof = json.opt("appProof") as? String ?: return null
                if (!validCredential(uid, token, appProof) ||
                    !EmulatorWorkReportTransport.COMPANY_PATTERN.matches(company)
                ) return null
                val binding = VerifiedDraftBinding(PROJECT, PROJECT, uid, company)
                StoredSession(EmulatorDeliverySessionKey(binding, generation), token, appProof)
            }
        } catch (_: IOException) {
            null
        } catch (_: JSONException) {
            null
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    // Accept only unsigned demo-project Auth emulator tokens bound to their declared UID.
    private fun validCredential(uid: String, token: String, appProof: String): Boolean {
        if (!uidPattern.matches(uid) || !proofPattern.matches(appProof) || token.length !in 1..8192) return false
        val parts = tokenPattern.matchEntire(token) ?: return false
        return try {
            val flags = Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP
            val header = decodeObject(Base64.decode(parts.groupValues[1], flags)) ?: return false
            val claims = decodeObject(Base64.decode(parts.groupValues[2], flags)) ?: return false
            header.opt("alg") == "none" && claims.opt("sub") == uid && claims.opt("aud") == PROJECT &&
                claims.opt("iss") == "https://securetoken.google.com/$PROJECT"
        } catch (_: IOException) {
            false
        } catch (_: JSONException) {
            false
        } catch (_: IllegalArgumentException) {
            false
        }
    }

    private fun decodeObject(bytes: ByteArray): JSONObject? {
        val json = JSONTokener(Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString())
        val obj = json.nextValue() as? JSONObject ?: return null
        return obj.takeIf { json.nextClean() == '\u0000' }
    }

    private class StoredSession(
        val key: EmulatorDeliverySessionKey,
        val token: String,
        val appProof: String,
    )
}
