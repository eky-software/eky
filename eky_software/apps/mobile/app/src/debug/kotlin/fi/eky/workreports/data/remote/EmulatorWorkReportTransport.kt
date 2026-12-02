package fi.eky.workreports.data.remote

import fi.eky.workreports.application.DeliveryAttemptResult
import fi.eky.workreports.application.DeliveryFailure
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportTransport
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URL
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/** Loopback transport for synthetic demo-project sessions. */
internal class EmulatorWorkReportTransport(
    private val uid: String,
    private val token: String,
    private val appProof: String,
    private val openConnection: (URL) -> HttpURLConnection = {
        it.openConnection(Proxy.NO_PROXY) as HttpURLConnection
    },
) : WorkReportTransport {
    init {
        require(uid.isNotEmpty() && uid.length <= 128 && uid.toByteArray(Charsets.UTF_8).size <= 512)
        require(token.length in 1..8192 && token.matches(Regex("[A-Za-z0-9._-]+")))
        require(appProof.matches(Regex("[A-Za-z0-9_-]{43}")))
    }

    fun verifyBinding(): VerifiedDraftBinding {
        try {
            val response = request(ACCESS_PATH)
            if (response.status != HttpURLConnection.HTTP_OK || !response.validHeaders) throw InvalidEmulatorResponse()
            return EmulatorResponseReader.binding(response.body, uid)
        } catch (_: IOException) {
            throw IllegalStateException("The local emulator binding could not be verified.")
        } catch (_: InvalidEmulatorResponse) {
            throw IllegalStateException("The local emulator binding could not be verified.")
        }
    }

    override fun send(binding: VerifiedDraftBinding, reportId: UUID, body: ByteArray): DeliveryAttemptResult {
        if (binding.environmentId != DEMO_PROJECT || binding.firebaseProjectId != DEMO_PROJECT ||
            binding.uid != uid || !COMPANY_PATTERN.matches(binding.cloudCompanyId)) {
            return DeliveryAttemptResult.ActionRequired(DeliveryFailure.CONTEXT_MISMATCH)
        }
        return RelayWorkReportTransport(
            expectedBinding = binding,
            endpoint = URL(ENDPOINT + RelayWorkReportTransport.SUBMIT_PATH),
            openConnection = openConnection,
            token = token,
            appProof = appProof,
        ).send(binding, reportId, body)
    }

    private fun request(path: String): EmulatorResponse {
        val connection = openConnection(URL(ENDPOINT + path))
        val expired = AtomicBoolean(false)
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(30)
        val timeout = watchdog.schedule({ expired.set(true); connection.disconnect() }, 30, TimeUnit.SECONDS)
        try {
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.connectTimeout = 30_000
            connection.readTimeout = 30_000
            connection.requestMethod = "GET"
            connection.setRequestProperty("Authorization", "Bearer $token")
            connection.setRequestProperty("X-Firebase-AppCheck", appProof)
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty("Accept-Encoding", "identity")
            val status = connection.responseCode
            val limit = if (status == 200) MAX_SUCCESS_BYTES else MAX_ERROR_BYTES
            val declaredLength = connection.getHeaderFieldLong("Content-Length", -1)
            if (declaredLength > limit) throw IOException("Invalid emulator response length.")
            val bytes = ByteArrayOutputStream()
            val stream = if (status >= 400) connection.errorStream else connection.inputStream
            stream?.use {
                val buffer = ByteArray(1024)
                while (true) {
                    val remaining = deadline - System.nanoTime()
                    if (expired.get() || remaining <= 0) throw IOException("Local emulator request timed out.")
                    connection.readTimeout = TimeUnit.NANOSECONDS.toMillis(remaining).coerceIn(1, 30_000).toInt()
                    val count = it.read(buffer)
                    if (count < 0) break
                    if (bytes.size() + count > limit) throw IOException("Invalid emulator response length.")
                    bytes.write(buffer, 0, count)
                }
            }
            if (expired.get() || System.nanoTime() >= deadline) throw IOException("Local emulator request timed out.")
            if (declaredLength >= 0 && declaredLength != bytes.size().toLong()) throw IOException("Incomplete emulator response.")
            val validHeaders = singleHeader(connection, "Cache-Control")?.trim()?.equals("no-store", true) == true &&
                singleHeader(connection, "Content-Type")?.matches(JSON_CONTENT_TYPE) == true &&
                headerValues(connection, "Content-Encoding").let { it.isEmpty() ||
                    (it.size == 1 && it.single().equals("identity", true)) }
            val retry = singleHeader(connection, "Retry-After")?.takeIf { it.matches(Regex("[1-9][0-9]{0,4}")) }
                ?.toLongOrNull()?.takeIf { it in 1..86_400 }
            return EmulatorResponse(status, bytes.toByteArray(), validHeaders, retry)
        } finally {
            timeout.cancel(false)
            connection.disconnect()
        }
    }

    private fun singleHeader(connection: HttpURLConnection, name: String): String? {
        return headerValues(connection, name).singleOrNull()
    }

    private fun headerValues(connection: HttpURLConnection, name: String): List<String> =
        connection.headerFields.entries.filter { it.key?.equals(name, true) == true }.flatMap { it.value }

    private data class EmulatorResponse(
        val status: Int,
        val body: ByteArray,
        val validHeaders: Boolean,
        val retryAfterSeconds: Long?,
    )

    companion object {
        internal const val DEMO_PROJECT = "demo-eky-work-reports"
        private const val ENDPOINT = "http://127.0.0.1:15001/demo-eky-work-reports/us-central1/authorizationProbe"
        private const val ACCESS_PATH = "/v1/me/report-access"
        private const val MAX_SUCCESS_BYTES = 4_096
        private const val MAX_ERROR_BYTES = 8_192
        internal val COMPANY_PATTERN = Regex("[A-Za-z0-9_-]{1,128}")
        private val JSON_CONTENT_TYPE = Regex("application/json(?:\\s*;\\s*charset=utf-8)?", RegexOption.IGNORE_CASE)
        private val watchdog = Executors.newSingleThreadScheduledExecutor { task ->
            Thread(task, "emulator-report-deadline").apply { isDaemon = true }
        }
    }
}
