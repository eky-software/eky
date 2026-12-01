package fi.eky.workreports.data.remote

import java.io.IOException
import java.net.HttpURLConnection
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

internal fun <T> HttpURLConnection.withRelayDeadline(
    timeoutMillis: Long,
    request: (timeLeftMillis: () -> Int) -> T,
): T {
    val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMillis)
    fun timeLeft(): Int {
        val remaining = deadline - System.nanoTime()
        if (remaining <= 0) throw IOException("Work report relay request timed out.")
        return TimeUnit.NANOSECONDS.toMillis(remaining).coerceAtLeast(1).toInt()
    }
    val timeout = relayWatchdog.schedule({ disconnect() }, timeoutMillis, TimeUnit.MILLISECONDS)
    try {
        val result = request(::timeLeft)
        timeLeft()
        return result
    } finally {
        timeout.cancel(false)
        disconnect()
    }
}

private val relayWatchdog = Executors.newSingleThreadScheduledExecutor { task ->
    Thread(task, "work-report-relay-deadline").apply { isDaemon = true }
}
