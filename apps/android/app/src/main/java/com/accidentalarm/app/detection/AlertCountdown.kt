package com.accidentalarm.app.detection

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.ceil

/** Pure countdown logic for the false-alarm cancellation window. */
class AlertCountdown(val totalSeconds: Int = DEFAULT_SECONDS) {
    private var startedAt: Long? = null

    fun start(nowMs: Long) {
        startedAt = nowMs
    }

    /** Whole seconds left, rounded up, never negative. */
    fun secondsRemaining(nowMs: Long): Int {
        val start = startedAt ?: return totalSeconds
        val leftMs = totalSeconds * 1000L - (nowMs - start)
        return if (leftMs <= 0) 0 else ceil(leftMs / 1000.0).toInt()
    }

    fun isExpired(nowMs: Long): Boolean = startedAt != null && secondsRemaining(nowMs) == 0

    companion object {
        const val DEFAULT_SECONDS = 30
    }
}

/** Builds the SMS text sent from the phone to emergency contacts. */
object AlertMessage {
    fun build(
        reporterName: String?,
        occurredAtMs: Long,
        latitude: Double?,
        longitude: Double?,
        timeZone: TimeZone = TimeZone.getDefault()
    ): String {
        val who = reporterName?.trim()?.ifBlank { null } ?: "An AccidentAlarm user"
        val fmt = SimpleDateFormat("d MMM yyyy, HH:mm zzz", Locale.ENGLISH).apply { this.timeZone = timeZone }
        val time = fmt.format(Date(occurredAtMs))
        val where = if (latitude != null && longitude != null) {
            "https://maps.google.com/?q=%.6f,%.6f".format(Locale.US, latitude, longitude)
        } else {
            "unavailable (no GPS fix)"
        }
        return "ACCIDENT ALERT: $who may have been in a road accident at $time. " +
            "Location: $where . Sent automatically by AccidentAlarm."
    }
}
