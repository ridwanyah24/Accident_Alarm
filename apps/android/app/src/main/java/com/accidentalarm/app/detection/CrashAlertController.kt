package com.accidentalarm.app.detection

import android.content.Context
import android.media.AudioAttributes
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import com.accidentalarm.app.data.model.IncidentLocationDto
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

sealed class CrashAlertState {
    object Idle : CrashAlertState()
    data class Countdown(val event: CrashEvent, val secondsLeft: Int, val totalSeconds: Int) : CrashAlertState()
    object Sending : CrashAlertState()
    data class Sent(val result: DispatchResult) : CrashAlertState()
    data class Cancelled(val recorded: Boolean) : CrashAlertState()
}

/**
 * Owns the crash-alert flow: countdown → (cancel ⇒ false alarm) or (expire ⇒ send alert).
 *
 * The countdown runs here, in the app process kept alive by the foreground detection
 * service, **not** in the alert screen, so the alert is still sent if the screen never
 * comes up (locked phone, unconscious driver).
 */
object CrashAlertController {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val _state = MutableStateFlow<CrashAlertState>(CrashAlertState.Idle)
    val state: StateFlow<CrashAlertState> = _state.asStateFlow()

    private var countdownJob: Job? = null
    private var pending: Pending? = null
    private var ringtone: Ringtone? = null

    private class Pending(
        val event: CrashEvent,
        val occurredAtMs: Long,
        val location: IncidentLocationDto?,
        val totalSeconds: Int
    )

    val isActive: Boolean
        get() = _state.value is CrashAlertState.Countdown || _state.value == CrashAlertState.Sending

    /** Starts the countdown for a detected crash. Ignored while another alert is in progress. */
    fun trigger(
        context: Context,
        event: CrashEvent,
        location: IncidentLocationDto?,
        totalSeconds: Int = AlertCountdown.DEFAULT_SECONDS
    ) {
        if (isActive) return
        val app = context.applicationContext
        val p = Pending(event, System.currentTimeMillis(), location, totalSeconds)
        pending = p

        val countdown = AlertCountdown(totalSeconds).apply { start(SystemClock.elapsedRealtime()) }
        _state.value = CrashAlertState.Countdown(event, totalSeconds, totalSeconds)
        startAlarm(app)
        AlertNotifications.showCountdown(app, totalSeconds)

        countdownJob?.cancel()
        countdownJob = scope.launch {
            while (isActive) {
                val now = SystemClock.elapsedRealtime()
                val left = countdown.secondsRemaining(now)
                val current = _state.value
                if (current is CrashAlertState.Countdown && current.secondsLeft != left) {
                    _state.value = current.copy(secondsLeft = left)
                    AlertNotifications.showCountdown(app, left)
                }
                if (countdown.isExpired(now)) {
                    send(app)
                    break
                }
                delay(200)
            }
        }
    }

    /** "I'm OK": stop the alarm and store the false alarm on the server. */
    fun cancel(context: Context) {
        val p = pending ?: return
        if (_state.value !is CrashAlertState.Countdown) return
        countdownJob?.cancel()
        stopAlarm(context)
        val app = context.applicationContext
        AlertNotifications.cancelAlert(app)
        _state.value = CrashAlertState.Cancelled(recorded = false)
        scope.launch {
            val recorded = withContext(Dispatchers.IO) {
                AlertDispatcher(app).recordFalseAlarm(p.event, p.occurredAtMs, p.location, p.totalSeconds)
            }
            if (_state.value is CrashAlertState.Cancelled) _state.value = CrashAlertState.Cancelled(recorded)
        }
    }

    /** "Send help now": skip the rest of the countdown. */
    fun sendNow(context: Context) {
        if (_state.value !is CrashAlertState.Countdown) return
        countdownJob?.cancel()
        scope.launch { send(context.applicationContext) }
    }

    /** Clears the finished alert so a new one can be detected. */
    fun dismiss(context: Context) {
        if (isActive) return
        pending = null
        AlertNotifications.cancelAlert(context.applicationContext)
        _state.value = CrashAlertState.Idle
    }

    private suspend fun send(app: Context) {
        val p = pending ?: return
        stopAlarm(app)
        _state.value = CrashAlertState.Sending
        AlertNotifications.showSending(app)
        val result = withContext(Dispatchers.IO) {
            AlertDispatcher(app).dispatch(p.event, p.occurredAtMs, p.location, p.totalSeconds)
        }
        _state.value = CrashAlertState.Sent(result)
        AlertNotifications.showSent(app, result)
    }

    private fun startAlarm(context: Context) {
        try {
            val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            ringtone = RingtoneManager.getRingtone(context, uri)?.apply {
                audioAttributes = AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) isLooping = true
                play()
            }
        } catch (_: Exception) {
            // Sound is best-effort; the countdown continues regardless.
        }
        vibrator(context)?.let { v ->
            val pattern = longArrayOf(0, 800, 400)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                v.vibrate(VibrationEffect.createWaveform(pattern, 0))
            } else {
                @Suppress("DEPRECATION")
                v.vibrate(pattern, 0)
            }
        }
    }

    private fun stopAlarm(context: Context) {
        runCatching { ringtone?.stop() }
        ringtone = null
        vibrator(context)?.cancel()
    }

    @Suppress("DEPRECATION")
    private fun vibrator(context: Context): Vibrator? =
        context.applicationContext.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
}
