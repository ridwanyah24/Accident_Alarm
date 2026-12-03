package com.accidentalarm.app.detection

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.telephony.SmsManager
import android.util.Log
import androidx.core.content.ContextCompat
import com.accidentalarm.app.data.local.SessionStorage
import com.accidentalarm.app.data.model.*
import com.accidentalarm.app.data.repository.IncidentRepository
import com.accidentalarm.app.location.AccidentLocationManager
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

data class DispatchResult(
    val referenceCode: String?,
    val smsSent: Int,
    val smsTargets: Int,
    /** True when the server could not be reached and the report was queued for retry. */
    val queuedForRetry: Boolean,
    val hadLocation: Boolean
)

/**
 * Sends the emergency alert once the countdown expires:
 *  1. Texts every emergency contact directly from the phone (works without mobile data).
 *  2. Sends the accident report (time, GPS, sensor readings) to the server over mobile
 *     data so the dispatch centre sees it; if offline it is queued and retried.
 */
class AlertDispatcher(private val context: Context) {

    private val session = SessionStorage(context)
    private val repository = IncidentRepository(context)

    suspend fun dispatch(event: CrashEvent, occurredAtMs: Long, location: IncidentLocationDto?, countdownSeconds: Int): DispatchResult {
        val loc = location ?: AccidentLocationManager(context).getOneTimeLocation()

        val targets = session.contacts.filter { it.notifySms }
        val message = AlertMessage.build(session.profile?.fullName, occurredAtMs, loc?.latitude, loc?.longitude)
        val smsSent = targets.count { sendSms(it.phone, message) }

        val request = CreateIncidentRequest(
            category = IncidentCategory.COLLISION,
            reporterSeverity = ReporterSeverity.UNSURE,
            description = "Accident detected automatically by phone sensors (${event.reason}). " +
                "The user did not cancel within $countdownSeconds seconds.",
            occurredAtDevice = isoUtc(occurredAtMs),
            location = loc ?: IncidentLocationDto(
                latitude = 0.0,
                longitude = 0.0,
                source = LocationSource.MANUAL,
                landmarkOrAddress = "GPS location unavailable at time of detection"
            ),
            reportSource = ReportSource.AUTO_DETECTED,
            detectionData = event.toDetectionData(countdownSeconds, deviceSmsSent = targets.isNotEmpty() && smsSent == targets.size)
        )

        val key = UUID.randomUUID().toString()
        val result = repository.submitIncident(request, key)
        val ref = result.getOrNull()?.referenceCode
        if (result.isFailure) {
            Log.w(TAG, "Alert submission failed; queued for retry", result.exceptionOrNull())
            PendingAlertWorker.enqueueIncident(context, request, key)
        }
        return DispatchResult(ref, smsSent, targets.size, result.isFailure, loc != null)
    }

    /** Records the cancelled alert for evaluation; queued for retry when offline. */
    suspend fun recordFalseAlarm(event: CrashEvent, occurredAtMs: Long, location: IncidentLocationDto?, countdownSeconds: Int): Boolean {
        if (!session.isSignedIn) return false
        val request = FalseAlarmRequest(
            occurredAtDevice = isoUtc(occurredAtMs),
            location = location,
            detectionData = event.toDetectionData(countdownSeconds, deviceSmsSent = false)
        )
        val ok = repository.reportFalseAlarm(request).isSuccess
        if (!ok) PendingAlertWorker.enqueueFalseAlarm(context, request)
        return ok
    }

    private fun sendSms(phone: String, message: String): Boolean {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.SEND_SMS) != PackageManager.PERMISSION_GRANTED) {
            return false
        }
        return try {
            val sms: SmsManager = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                context.getSystemService(SmsManager::class.java)
            } else {
                @Suppress("DEPRECATION")
                SmsManager.getDefault()
            }
            val parts = sms.divideMessage(message)
            if (parts.size > 1) sms.sendMultipartTextMessage(phone, null, parts, null, null)
            else sms.sendTextMessage(phone, null, message, null, null)
            true
        } catch (e: Exception) {
            Log.e(TAG, "SMS to emergency contact failed", e)
            false
        }
    }

    companion object {
        private const val TAG = "AlertDispatcher"

        fun isoUtc(ms: Long): String =
            SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
                timeZone = TimeZone.getTimeZone("UTC")
            }.format(Date(ms))
    }
}

fun CrashEvent.toDetectionData(countdownSeconds: Int, deviceSmsSent: Boolean) = DetectionData(
    peakG = peakG,
    peakRotationRadS = peakRotationRadS,
    speedBeforeKmh = speedBeforeKmh,
    speedAfterKmh = speedAfterKmh,
    countdownSeconds = countdownSeconds,
    triggerReason = reason,
    deviceSmsSent = deviceSmsSent
)
