package fi.eky.workreports.data.remote

import fi.eky.workreports.application.DeliveryAttemptResult
import fi.eky.workreports.application.DeliveryFailure
import fi.eky.workreports.application.VerifiedDraftBinding
import fi.eky.workreports.application.WorkReportTransport
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID

internal enum class RelayProofRefresh { ID_TOKEN, APP_CHECK }

internal data class RelayPostResult(
    val delivery: DeliveryAttemptResult,
    val proofRefresh: RelayProofRefresh? = null,
    val bindingDenied: Boolean = false,
)

internal class RelayWorkReportTransport(
    private val expectedBinding: VerifiedDraftBinding,
    private val endpoint: URL,
    private val openConnection: (URL) -> HttpURLConnection,
    private val canStartRequest: () -> Boolean = { true },
    private val token: String,
    private val appProof: String,
    private val timeoutMillis: Long = MAX_POST_MILLIS,
) : WorkReportTransport {
    override fun send(binding: VerifiedDraftBinding, reportId: UUID, body: ByteArray): DeliveryAttemptResult =
        sendWithChallenge(binding, reportId, body).delivery

    fun sendWithChallenge(binding: VerifiedDraftBinding, reportId: UUID, body: ByteArray): RelayPostResult {
        if (binding != expectedBinding || !COMPANY_PATTERN.matches(binding.cloudCompanyId)) {
            return RelayPostResult(DeliveryAttemptResult.ActionRequired(DeliveryFailure.CONTEXT_MISMATCH))
        }
        if (!validToken(token) || !validToken(appProof) || !canStartRequest() || timeoutMillis <= 0) {
            return RelayPostResult(DeliveryAttemptResult.Retry())
        }
        if (body.isEmpty() || body.size > MAX_REPORT_BYTES || reportId.version() != 4 || reportId.variant() != 2) {
            return RelayPostResult(DeliveryAttemptResult.ActionRequired(DeliveryFailure.INVALID_REPORT))
        }
        return try {
            val response = request(binding.cloudCompanyId, body)
            val result = response.classify(binding, reportId)
            if (canStartRequest()) result else RelayPostResult(DeliveryAttemptResult.Retry())
        } catch (_: IOException) {
            RelayPostResult(DeliveryAttemptResult.Retry())
        } catch (_: InvalidRelayResponse) {
            // A broken reply can follow a committed write. Preserve the frozen ID and body.
            RelayPostResult(DeliveryAttemptResult.Retry())
        }
    }

    private fun RelayResponse.classify(binding: VerifiedDraftBinding, reportId: UUID): RelayPostResult {
        if (status == HttpURLConnection.HTTP_OK) {
            if (!validHeaders) return RelayPostResult(DeliveryAttemptResult.Retry())
            return RelayPostResult(DeliveryAttemptResult.Accepted(RelayResponseReader.receipt(body, binding, reportId)))
        }
        if (status in 201..299 || status >= 500) return RelayPostResult(DeliveryAttemptResult.Retry())

        val code = if (validHeaders) RelayResponseReader.errorCode(body) else null
        if (status == 429) {
            return RelayPostResult(DeliveryAttemptResult.Retry(if (code == "rate_limited") retryAfterSeconds else null))
        }
        val challenge = when {
            status == 401 && code == "unauthorized" -> RelayProofRefresh.ID_TOKEN
            status == 403 && code == "app_check_invalid" -> RelayProofRefresh.APP_CHECK
            else -> null
        }
        val failure = failure(status, code)
        val bindingDenied = code == "session_revoked" && status == 401 ||
            failure in setOf(DeliveryFailure.ACCOUNT_UNAVAILABLE, DeliveryFailure.CONTEXT_MISMATCH, DeliveryFailure.AUTHORIZATION)
        return RelayPostResult(DeliveryAttemptResult.ActionRequired(failure), challenge, bindingDenied)
    }

    private fun failure(status: Int, code: String?): DeliveryFailure = when {
        status == 401 && code in setOf("unauthorized", "session_revoked") -> DeliveryFailure.AUTHENTICATION
        status == 401 && code in setOf("user_disabled", "user_unavailable") -> DeliveryFailure.ACCOUNT_UNAVAILABLE
        status == 403 && code == "app_check_invalid" -> DeliveryFailure.APP_CHECK
        status == 403 && code == "context_mismatch" -> DeliveryFailure.CONTEXT_MISMATCH
        status == 403 && code == "forbidden" -> DeliveryFailure.AUTHORIZATION
        status in setOf(400, 413, 415) && code in setOf("invalid_report", "payload_too_large", "unsupported_media_type") ->
            DeliveryFailure.INVALID_REPORT
        status == 409 && code in setOf("report_conflict", "report_id_unavailable") -> DeliveryFailure.CONFLICT
        else -> DeliveryFailure.UNEXPECTED_RESPONSE
    }

    private fun request(company: String, body: ByteArray): RelayResponse {
        val connection = openConnection(endpoint)
        return connection.withRelayDeadline(timeoutMillis.coerceAtMost(MAX_POST_MILLIS)) { timeLeft ->
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.connectTimeout = timeLeft()
            connection.readTimeout = timeLeft()
            connection.requestMethod = "POST"
            connection.setRequestProperty("Authorization", "Bearer $token")
            connection.setRequestProperty("X-Firebase-AppCheck", appProof)
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty("Accept-Encoding", "identity")
            connection.setRequestProperty("X-Eky-Expected-Company", company)
            connection.setRequestProperty("Content-Type", "application/json")
            connection.doOutput = true
            connection.setFixedLengthStreamingMode(body.size)
            if (!canStartRequest()) throw IOException("Work report session ended.")
            connection.outputStream.use { it.write(body) }
            connection.readTimeout = timeLeft()
            val status = connection.responseCode
            val limit = if (status == 200) MAX_SUCCESS_BYTES else MAX_ERROR_BYTES
            val declaredLength = connection.getHeaderFieldLong("Content-Length", -1)
            if (declaredLength > limit) throw IOException("Invalid relay response length.")
            val bytes = ByteArrayOutputStream()
            val stream = if (status >= 400) connection.errorStream else connection.inputStream
            stream?.use {
                val buffer = ByteArray(1024)
                while (true) {
                    connection.readTimeout = timeLeft()
                    val count = it.read(buffer)
                    if (count < 0) break
                    if (bytes.size() + count > limit) throw IOException("Invalid relay response length.")
                    bytes.write(buffer, 0, count)
                }
            }
            if (declaredLength >= 0 && declaredLength != bytes.size().toLong()) throw IOException("Incomplete relay response.")
            val validHeaders = singleHeader(connection, "Cache-Control")?.trim()?.equals("no-store", true) == true &&
                singleHeader(connection, "Content-Type")?.matches(JSON_CONTENT_TYPE) == true &&
                headerValues(connection, "Content-Encoding").let { it.isEmpty() ||
                    (it.size == 1 && it.single().equals("identity", true)) }
            val retry = singleHeader(connection, "Retry-After")?.takeIf { it.matches(Regex("[1-9][0-9]{0,4}")) }
                ?.toLongOrNull()?.takeIf { it in 1..86_400 }
            RelayResponse(status, bytes.toByteArray(), validHeaders, retry)
        }
    }

    private fun singleHeader(connection: HttpURLConnection, name: String): String? {
        return headerValues(connection, name).singleOrNull()
    }

    private fun headerValues(connection: HttpURLConnection, name: String): List<String> =
        connection.headerFields.entries.filter { it.key?.equals(name, true) == true }.flatMap { it.value }

    private data class RelayResponse(
        val status: Int,
        val body: ByteArray,
        val validHeaders: Boolean,
        val retryAfterSeconds: Long?,
    )

    companion object {
        internal const val SUBMIT_PATH = "/v1/work-reports"
        private val TOKEN_PATTERN = Regex("[A-Za-z0-9._-]+")
        internal fun validToken(token: String): Boolean = token.length in 1..8192 && TOKEN_PATTERN.matches(token)
        private const val MAX_REPORT_BYTES = 262_144
        private const val MAX_SUCCESS_BYTES = 4_096
        private const val MAX_ERROR_BYTES = 8_192
        internal val COMPANY_PATTERN = Regex("[A-Za-z0-9_-]{1,128}")
        private val JSON_CONTENT_TYPE = Regex("application/json(?:\\s*;\\s*charset=utf-8)?", RegexOption.IGNORE_CASE)
        private const val MAX_POST_MILLIS = 30_000L
    }
}
