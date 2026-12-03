package com.accidentalarm.app.detection

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import android.os.Build
import android.os.IBinder
import android.os.Looper
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.accidentalarm.app.data.local.SessionStorage
import com.accidentalarm.app.data.model.IncidentLocationDto
import com.accidentalarm.app.data.model.LocationSource
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Driving mode: a foreground service (with a visible notification) that feeds the
 * accelerometer, gyroscope and GPS speed into [CrashDetector]. It only runs while the
 * user has switched Driving mode on; there is no hidden background tracking.
 */
class CrashDetectionService : Service(), SensorEventListener {

    private lateinit var sensorManager: SensorManager
    private lateinit var fusedClient: FusedLocationProviderClient
    private val detector = CrashDetector()
    private var lastLocation: Location? = null
    private var listening = false

    private val locationCallback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            val loc = result.lastLocation ?: return
            lastLocation = loc
            if (loc.hasSpeed()) {
                detector.onSpeed(loc.elapsedRealtimeNanos / 1_000_000, loc.speed * 3.6)
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        sensorManager = getSystemService(Context.SENSOR_SERVICE) as SensorManager
        fusedClient = LocationServices.getFusedLocationProviderClient(this)
        AlertNotifications.createChannels(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            SessionStorage(this).drivingModeEnabled = false
            stopSelf()
            return START_NOT_STICKY
        }

        val stopIntent = PendingIntent.getService(
            this, 1, Intent(this, CrashDetectionService::class.java).setAction(ACTION_STOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION else 0
        try {
            ServiceCompat.startForeground(
                this, AlertNotifications.ID_DETECTION,
                AlertNotifications.detectionNotification(this, stopIntent), type
            )
        } catch (e: Exception) {
            // Missing location permission or started from the background: cannot run.
            SessionStorage(this).drivingModeEnabled = false
            stopSelf()
            return START_NOT_STICKY
        }

        startListening()
        _running.value = true
        return START_STICKY
    }

    @SuppressLint("MissingPermission")
    private fun startListening() {
        if (listening) return
        listening = true
        detector.reset()
        sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)?.let {
            sensorManager.registerListener(this, it, SensorManager.SENSOR_DELAY_GAME)
        }
        sensorManager.getDefaultSensor(Sensor.TYPE_GYROSCOPE)?.let {
            sensorManager.registerListener(this, it, SensorManager.SENSOR_DELAY_GAME)
        }
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 2_000)
            .setMinUpdateIntervalMillis(1_000)
            .build()
        runCatching { fusedClient.requestLocationUpdates(request, locationCallback, Looper.getMainLooper()) }
    }

    override fun onSensorChanged(event: SensorEvent) {
        val t = event.timestamp / 1_000_000
        val v = event.values
        when (event.sensor.type) {
            Sensor.TYPE_GYROSCOPE -> detector.onGyroscope(t, v[0].toDouble(), v[1].toDouble(), v[2].toDouble())
            Sensor.TYPE_ACCELEROMETER -> {
                val crash = detector.onAccelerometer(t, v[0].toDouble(), v[1].toDouble(), v[2].toDouble())
                if (crash != null && !CrashAlertController.isActive) {
                    CrashAlertController.trigger(applicationContext, crash, lastLocation?.toDto())
                }
            }
        }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit

    override fun onDestroy() {
        sensorManager.unregisterListener(this)
        fusedClient.removeLocationUpdates(locationCallback)
        listening = false
        _running.value = false
        super.onDestroy()
    }

    companion object {
        private const val ACTION_STOP = "com.accidentalarm.app.STOP_DETECTION"

        private val _running = MutableStateFlow(false)
        /** Whether Driving mode is currently active (for the Home screen toggle). */
        val running: StateFlow<Boolean> = _running.asStateFlow()

        fun start(context: Context) {
            SessionStorage(context).drivingModeEnabled = true
            ContextCompat.startForegroundService(context, Intent(context, CrashDetectionService::class.java))
        }

        fun stop(context: Context) {
            SessionStorage(context).drivingModeEnabled = false
            context.stopService(Intent(context, CrashDetectionService::class.java))
        }

        fun Location.toDto() = IncidentLocationDto(
            latitude = latitude,
            longitude = longitude,
            accuracyMetres = if (hasAccuracy()) accuracy else null,
            source = LocationSource.GPS
        )
    }
}
