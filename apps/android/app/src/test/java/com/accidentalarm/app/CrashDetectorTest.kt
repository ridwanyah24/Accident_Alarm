package com.accidentalarm.app

import com.accidentalarm.app.detection.AlertCountdown
import com.accidentalarm.app.detection.AlertMessage
import com.accidentalarm.app.detection.CrashDetector
import com.accidentalarm.app.detection.CrashEvent
import org.junit.Assert.*
import org.junit.Test
import java.util.TimeZone

/**
 * Synthetic sensor traces for the crash-detection algorithm. Sampling: accelerometer and
 * gyroscope every 20 ms (50 Hz), GPS speed every 1 s.
 */
class CrashDetectorTest {

    private val g = CrashDetector.STANDARD_GRAVITY

    /** Feeds a trace and returns the first crash event detected, if any. */
    private fun run(
        durationMs: Long,
        speedAt: (Long) -> Double?,
        accelGAt: (Long) -> Double,
        gyroAt: (Long) -> Double = { 0.1 }
    ): CrashEvent? {
        val d = CrashDetector()
        var event: CrashEvent? = null
        var t = 0L
        while (t <= durationMs) {
            if (t % 1000 == 0L) speedAt(t)?.let { d.onSpeed(t, it) }
            d.onGyroscope(t, gyroAt(t), 0.0, 0.0)
            val e = d.onAccelerometer(t, 0.0, 0.0, accelGAt(t) * g)
            if (e != null && event == null) event = e
            t += 20
        }
        return event
    }

    private val impactAt = 20_000L

    /** Driving at 60 km/h, then stopped after impact. */
    private val crashSpeed: (Long) -> Double = { t -> if (t < impactAt) 60.0 else 0.0 }

    /** Short 6 g spike over 60 ms. */
    private fun spike(peak: Double): (Long) -> Double = { t -> if (t in impactAt until impactAt + 60) peak else 1.0 }

    @Test
    fun realCrash_impactRotationAndStillness_triggers() {
        val event = run(
            30_000, crashSpeed, spike(6.0),
            gyroAt = { t -> if (t in impactAt..impactAt + 400) 4.5 else 0.1 }
        )
        assertNotNull(event)
        event!!
        assertEquals(6.0, event.peakG, 0.01)
        assertTrue(event.peakRotationRadS >= 4.5)
        assertEquals(60.0, event.speedBeforeKmh!!, 0.01)
        assertEquals(0.0, event.speedAfterKmh!!, 0.01)
        assertTrue(event.reason.contains("ROTATION"))
        assertTrue(event.reason.contains("SUDDEN_STOP"))
    }

    @Test
    fun crashWithoutRotation_butSuddenStop_triggers() {
        val event = run(30_000, crashSpeed, spike(5.0))
        assertNotNull(event)
        assertTrue(event!!.reason.contains("SUDDEN_STOP"))
    }

    @Test
    fun phoneDroppedWhileStationary_doesNotTrigger() {
        // Not moving at all; phone falls on the floor (impact + tumble) and lies still.
        val event = run(
            30_000, { 0.0 }, spike(8.0),
            gyroAt = { t -> if (t in impactAt - 300..impactAt + 300) 6.0 else 0.0 }
        )
        assertNull(event)
    }

    @Test
    fun hardBrakingWithoutImpact_doesNotTrigger() {
        // 60 -> 0 km/h with ~1.4 g deceleration; never reaches the impact threshold.
        val event = run(
            30_000, crashSpeed,
            accelGAt = { t -> if (t in impactAt - 2000 until impactAt) 1.4 else 1.0 }
        )
        assertNull(event)
    }

    @Test
    fun potholeWhileDrivingOn_doesNotTrigger() {
        // Big jolt but the car keeps moving: vibration continues and speed stays at 60.
        val event = run(
            30_000, { 60.0 },
            accelGAt = { t ->
                when {
                    t in impactAt until impactAt + 40 -> 4.5
                    else -> if ((t / 20) % 2 == 0L) 1.8 else 0.4 // road vibration
                }
            },
            gyroAt = { 0.5 }
        )
        assertNull(event)
    }

    @Test
    fun impactThenPhoneHandled_doesNotTrigger() {
        // Impact + rotation, but then the user picks up and moves the phone (no stillness).
        val event = run(
            30_000, crashSpeed, { t ->
                when {
                    t in impactAt until impactAt + 60 -> 6.0
                    t in impactAt + 2000..impactAt + 4000 -> 2.0
                    else -> 1.0
                }
            },
            gyroAt = { t -> if (t in impactAt..impactAt + 300) 4.0 else 0.1 }
        )
        assertNull(event)
    }

    @Test
    fun noGps_requiresRotation() {
        val withRotation = run(
            30_000, { null }, spike(6.0),
            gyroAt = { t -> if (t in impactAt..impactAt + 300) 4.0 else 0.1 }
        )
        assertNotNull(withRotation)
        assertNull(withRotation!!.speedBeforeKmh)
        assertTrue(withRotation.reason.contains("no GPS"))

        val withoutRotation = run(30_000, { null }, spike(6.0))
        assertNull(withoutRotation)
    }

    @Test
    fun countdown_countsDownAndExpires() {
        val c = AlertCountdown(30)
        assertEquals(30, c.secondsRemaining(0))
        c.start(1_000)
        assertEquals(30, c.secondsRemaining(1_000))
        assertEquals(30, c.secondsRemaining(1_500))
        assertEquals(29, c.secondsRemaining(2_001))
        assertFalse(c.isExpired(30_999))
        assertEquals(1, c.secondsRemaining(30_999))
        assertTrue(c.isExpired(31_000))
        assertEquals(0, c.secondsRemaining(60_000))
    }

    @Test
    fun countdown_notStarted_neverExpires() {
        assertFalse(AlertCountdown(30).isExpired(1_000_000))
    }

    @Test
    fun smsMessage_containsTimeAndMapLink() {
        val msg = AlertMessage.build("Ada", 1_764_756_900_000, 6.5244, 3.3792, TimeZone.getTimeZone("UTC"))
        assertTrue(msg.startsWith("ACCIDENT ALERT: Ada"))
        assertTrue(msg.contains("https://maps.google.com/?q=6.524400,3.379200"))
        assertTrue(msg.contains("2025"))
        val noGps = AlertMessage.build(null, 0, null, null)
        assertTrue(noGps.contains("unavailable"))
    }
}
