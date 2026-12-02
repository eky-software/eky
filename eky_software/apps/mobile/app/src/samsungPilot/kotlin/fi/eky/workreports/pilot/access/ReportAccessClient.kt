package fi.eky.workreports.pilot.access

import fi.eky.workreports.data.remote.InvalidRelayResponse
import fi.eky.workreports.data.remote.RelayResponseReader
import fi.eky.workreports.data.remote.RelayWorkReportTransport
import fi.eky.workreports.data.remote.VerifiedReportAccess
import fi.eky.workreports.data.remote.withRelayDeadline
import java.io.InputStream
import java.net.URL
import javax.net.ssl.HttpsURLConnection
import kotlinx.coroutines.CancellationException

internal sealed interface ReportAccessResult {
    data class Verified(val access: VerifiedReportAccess) : ReportAccessResult
    data object Denied : ReportAccessResult
    data object Unavailable : ReportAccessResult
    data object SessionChanged : ReportAccessResult
}

internal class ReportAccessClient(
    private val acceptsCompany: (String) -> Boolean,
    private val open: (URL) -> HttpsURLConnection = { it.openConnection() as HttpsURLConnection },
    private val verify: (ByteArray, String, String) -> VerifiedReportAccess = { body, project, uid ->
        RelayResponseReader.access(body, project, uid, RelayWorkReportTransport.COMPANY_PATTERN::matches)
    },
) {
    fun check(
        project: String,
        uid: String,
        idToken: String,
        appCheckToken: String,
        timeoutMillis: Long = ACCESS_TIMEOUT_MILLIS,
        canStartRequest: () -> Boolean = { true },
    ): ReportAccessResult {
        if (project != PROJECT || uid.isBlank() || !RelayWorkReportTransport.validToken(idToken) ||
            !RelayWorkReportTransport.validToken(appCheckToken) || timeoutMillis <= 0
        ) {
            return ReportAccessResult.Unavailable
        }
        if (!canStartRequest()) return ReportAccessResult.SessionChanged
        return try {
            val connection = open(URL(ENDPOINT))
            connection.withRelayDeadline(timeoutMillis.coerceAtMost(ACCESS_TIMEOUT_MILLIS)) { timeLeft ->
                connection.requestMethod = "GET"
                connection.doOutput = false
                connection.instanceFollowRedirects = false
                connection.useCaches = false
                connection.connectTimeout = timeLeft()
                connection.readTimeout = timeLeft()
                connection.setRequestProperty("Authorization", "Bearer $idToken")
                connection.setRequestProperty("X-Firebase-AppCheck", appCheckToken)
                connection.setRequestProperty("Accept", "application/json")
                connection.setRequestProperty("Cache-Control", "no-store")
                if (!canStartRequest()) return@withRelayDeadline ReportAccessResult.SessionChanged
                when (connection.responseCode) {
                    200 -> {
                        val mediaType = connection.contentType?.substringBefore(';')?.trim()
                        val noStore = connection.getHeaderField("Cache-Control")?.split(',')
                            ?.any { it.trim().equals("no-store", ignoreCase = true) } == true
                        if (!mediaType.equals("application/json", ignoreCase = true) || !noStore ||
                            connection.contentLengthLong > MAX_BYTES
                        ) return@withRelayDeadline ReportAccessResult.Unavailable
                        val body = connection.inputStream.use { stream ->
                            readBounded(stream) { connection.readTimeout = timeLeft() }
                        }
                        if (body == null) return@withRelayDeadline ReportAccessResult.Unavailable
                        val access = verify(body, project, uid)
                        if (acceptsCompany(access.binding.cloudCompanyId)) ReportAccessResult.Verified(access)
                        else ReportAccessResult.Denied
                    }
                    401, 403 -> ReportAccessResult.Denied
                    else -> ReportAccessResult.Unavailable
                }
            }
        } catch (error: CancellationException) {
            throw error
        } catch (_: InvalidRelayResponse) {
            ReportAccessResult.Denied
        } catch (_: Exception) {
            ReportAccessResult.Unavailable
        }
    }

    private fun readBounded(stream: InputStream, beforeRead: () -> Unit): ByteArray? {
        val bytes = ByteArray(MAX_BYTES + 1)
        var count = 0
        while (count < bytes.size) {
            beforeRead()
            val read = stream.read(bytes, count, bytes.size - count)
            if (read == -1) return bytes.copyOf(count)
            count += read
        }
        return null
    }

    companion object {
        private const val PROJECT = "eky-projekti"
        private const val ENDPOINT =
            "https://europe-north1-eky-projekti.cloudfunctions.net/workerReportAccess/v1/me/report-access"
        private const val MAX_BYTES = 4096
        private const val ACCESS_TIMEOUT_MILLIS = 10_000L
    }
}
