package com.accidentalarm.app.detection

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.accidentalarm.app.MainActivity

object AlertNotifications {
    const val CHANNEL_DETECTION = "crash_detection_status"
    const val CHANNEL_ALERT = "crash_alert"
    const val ID_DETECTION = 1001
    private const val ID_ALERT = 1002

    const val ACTION_CANCEL_ALERT = "com.accidentalarm.app.CANCEL_ALERT"
    const val ACTION_SEND_NOW = "com.accidentalarm.app.SEND_NOW"

    fun createChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_DETECTION, "Crash detection status", NotificationManager.IMPORTANCE_LOW).apply {
                description = "Shown while Driving mode is watching for accidents."
            }
        )
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_ALERT, "Accident alerts", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "Countdown before your emergency contacts are alerted."
                enableVibration(true)
                setSound(null, null) // the alarm sound is played by CrashAlertController
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            }
        )
    }

    fun detectionNotification(context: Context, stopIntent: PendingIntent): Notification =
        NotificationCompat.Builder(context, CHANNEL_DETECTION)
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setContentTitle("Crash detection is on")
            .setContentText("Watching for accidents while you drive.")
            .setOngoing(true)
            .setContentIntent(openApp(context))
            .addAction(0, "Turn off", stopIntent)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build()

    fun showCountdown(context: Context, secondsLeft: Int) {
        val fullScreen = PendingIntent.getActivity(
            context, 10,
            Intent(context, CrashAlertActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val n = NotificationCompat.Builder(context, CHANNEL_ALERT)
            .setSmallIcon(android.R.drawable.ic_dialog_alert)
            .setContentTitle("Possible accident detected")
            .setContentText("Alerting your emergency contacts in $secondsLeft s. Tap \"I'm OK\" to cancel.")
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setFullScreenIntent(fullScreen, true)
            .setContentIntent(fullScreen)
            .addAction(0, "I'm OK — cancel", actionIntent(context, ACTION_CANCEL_ALERT, 11))
            .addAction(0, "Send help now", actionIntent(context, ACTION_SEND_NOW, 12))
            .build()
        notify(context, ID_ALERT, n)
    }

    fun showSending(context: Context) {
        notify(
            context, ID_ALERT,
            NotificationCompat.Builder(context, CHANNEL_ALERT)
                .setSmallIcon(android.R.drawable.ic_dialog_alert)
                .setContentTitle("Sending accident alert…")
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .build()
        )
    }

    fun showSent(context: Context, result: DispatchResult) {
        val text = buildString {
            append("Texted ${result.smsSent} of ${result.smsTargets} contacts. ")
            append(
                when {
                    result.referenceCode != null -> "Report ${result.referenceCode} sent to emergency coordinators."
                    result.queuedForRetry -> "Report will be sent when mobile data is available."
                    else -> ""
                }
            )
        }
        notify(
            context, ID_ALERT,
            NotificationCompat.Builder(context, CHANNEL_ALERT)
                .setSmallIcon(android.R.drawable.ic_dialog_alert)
                .setContentTitle("Accident alert sent")
                .setContentText(text)
                .setStyle(NotificationCompat.BigTextStyle().bigText(text))
                .setOnlyAlertOnce(true)
                .setContentIntent(
                    PendingIntent.getActivity(
                        context, 13,
                        Intent(context, CrashAlertActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                    )
                )
                .build()
        )
    }

    fun cancelAlert(context: Context) {
        NotificationManagerCompat.from(context).cancel(ID_ALERT)
    }

    private fun notify(context: Context, id: Int, n: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        NotificationManagerCompat.from(context).notify(id, n)
    }

    private fun openApp(context: Context): PendingIntent = PendingIntent.getActivity(
        context, 0, Intent(context, MainActivity::class.java),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    private fun actionIntent(context: Context, action: String, requestCode: Int): PendingIntent =
        PendingIntent.getBroadcast(
            context, requestCode,
            Intent(context, AlertActionReceiver::class.java).setAction(action),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
}

/** Handles the Cancel / Send-now buttons on the alert notification. */
class AlertActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            AlertNotifications.ACTION_CANCEL_ALERT -> CrashAlertController.cancel(context)
            AlertNotifications.ACTION_SEND_NOW -> CrashAlertController.sendNow(context)
        }
    }
}
