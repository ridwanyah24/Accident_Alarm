package com.accidentalarm.app.detection

import kotlin.math.abs
import kotlin.math.sqrt

/**
 * Tunable thresholds for [CrashDetector]. Defaults follow values commonly used in
 * smartphone crash-detection studies and must be calibrated on real devices.
 */
data class DetectionConfig(
    /** Acceleration magnitude (in g, gravity included) treated as an impact. */
    val impactThresholdG: Double = 4.0,
    /** Angular speed (rad/s) treated as a violent spin / rollover. */
    val rotationThresholdRadS: Double = 3.0,
    /** How far either side of the impact (ms) a rotation spike still counts. */
    val rotationWindowMs: Long = 1_000,
    /** The vehicle must have been moving at least this fast shortly before the impact. */
    val minSpeedBeforeKmh: Double = 15.0,
    /** How far back (ms) to look for that driving speed. */
    val speedLookbackMs: Long = 10_000,
    /** A "sudden stop": speed before at or above this … */
    val speedDropFromKmh: Double = 20.0,
    /** … and speed after below this. */
    val speedDropToKmh: Double = 5.0,
    /** Time after the impact (ms) to let the vehicle settle before checking for stillness. */
    val settleMs: Long = 1_500,
    /** Length (ms) of the post-crash stillness window. */
    val stillnessMs: Long = 3_000,
    /** Max deviation from 1 g allowed during stillness. */
    val stillnessToleranceG: Double = 0.6,
    /** Ignore new impacts for this long (ms) after a trigger. */
    val cooldownMs: Long = 5_000,
    /** If no GPS speed was seen for this long (ms), assume GPS is unavailable (e.g. tunnel). */
    val gpsStaleMs: Long = 30_000
)

/** A detected possible crash, with the readings that caused it. */
data class CrashEvent(
    val impactTimestampMs: Long,
    val peakG: Double,
    val peakRotationRadS: Double,
    val speedBeforeKmh: Double?,
    val speedAfterKmh: Double?,
    val reason: String
)

/**
 * Pure (Android-free) crash-detection state machine fed with sensor samples.
 *
 * A crash is reported only when all three hold:
 *  1. **Impact** – acceleration magnitude ≥ [DetectionConfig.impactThresholdG], while the
 *     vehicle had recently been moving (≥ [DetectionConfig.minSpeedBeforeKmh]). This
 *     ignores a phone dropped while walking or sitting still.
 *  2. **Confirmation** – a gyroscope spike ≥ [DetectionConfig.rotationThresholdRadS]
 *     within ±[DetectionConfig.rotationWindowMs] of the impact, **or** GPS shows a sudden
 *     stop (from ≥ 20 km/h to < 5 km/h).
 *  3. **Stillness** – after settling, the phone stays near 1 g for
 *     [DetectionConfig.stillnessMs] (vehicle stopped, occupant not moving the phone).
 *
 * When GPS has been silent for [DetectionConfig.gpsStaleMs] the speed checks are skipped
 * and a rotation spike is required instead.
 *
 * All timestamps are milliseconds on one monotonic clock (e.g. elapsedRealtime).
 */
class CrashDetector(private val config: DetectionConfig = DetectionConfig()) {

    private data class Sample(val t: Long, val v: Double)

    private val speeds = ArrayDeque<Sample>()
    private val rotations = ArrayDeque<Sample>()

    private var candidate: Candidate? = null
    private var cooldownUntil = Long.MIN_VALUE

    private class Candidate(
        val impactT: Long,
        var peakG: Double,
        val speedBefore: Double?
    ) {
        var stillnessBroken = false
    }

    /** Last state, for UI/debug. */
    val isEvaluatingImpact: Boolean get() = candidate != null

    fun reset() {
        speeds.clear()
        rotations.clear()
        candidate = null
        cooldownUntil = Long.MIN_VALUE
    }

    /** GPS speed sample in km/h. */
    fun onSpeed(t: Long, speedKmh: Double) {
        speeds.addLast(Sample(t, speedKmh))
        while (speeds.isNotEmpty() && speeds.first().t < t - 60_000) speeds.removeFirst()
    }

    /** Gyroscope sample (rad/s per axis). */
    fun onGyroscope(t: Long, x: Double, y: Double, z: Double) {
        rotations.addLast(Sample(t, magnitude(x, y, z)))
        while (rotations.isNotEmpty() && rotations.first().t < t - 5_000) rotations.removeFirst()
    }

    /**
     * Accelerometer sample in m/s² (gravity included, i.e. Sensor.TYPE_ACCELEROMETER).
     * Returns a [CrashEvent] when this sample completes a crash detection.
     */
    fun onAccelerometer(t: Long, x: Double, y: Double, z: Double): CrashEvent? {
        val g = magnitude(x, y, z) / STANDARD_GRAVITY
        val current = candidate

        if (current == null) {
            if (t >= cooldownUntil && g >= config.impactThresholdG) {
                val speedBefore = maxSpeedBetween(t - config.speedLookbackMs, t)
                val gpsStale = lastSpeedTime()?.let { t - it > config.gpsStaleMs } ?: true
                if (gpsStale || (speedBefore != null && speedBefore >= config.minSpeedBeforeKmh)) {
                    candidate = Candidate(t, g, if (gpsStale) null else speedBefore)
                }
            }
            return null
        }

        val sinceImpact = t - current.impactT
        val stillStart = config.settleMs
        val stillEnd = config.settleMs + config.stillnessMs

        when {
            sinceImpact < stillStart -> {
                // Secondary impacts while the vehicle settles just raise the peak.
                current.peakG = maxOf(current.peakG, g)
            }
            sinceImpact <= stillEnd -> {
                if (abs(g - 1.0) > config.stillnessToleranceG) current.stillnessBroken = true
            }
        }

        if (current.stillnessBroken) {
            // Phone kept moving (driving on, phone being handled): not a crash.
            candidate = null
            return null
        }

        if (sinceImpact < stillEnd) return null

        candidate = null
        return evaluate(current)
    }

    private fun evaluate(c: Candidate): CrashEvent? {
        val peakRotation = rotations
            .filter { abs(it.t - c.impactT) <= config.rotationWindowMs }
            .maxOfOrNull { it.v } ?: 0.0
        val rotationOk = peakRotation >= config.rotationThresholdRadS

        val speedAfter = speeds.lastOrNull { it.t > c.impactT }?.v
        val speedDropOk = c.speedBefore != null && speedAfter != null &&
            c.speedBefore >= config.speedDropFromKmh && speedAfter < config.speedDropToKmh

        if (!rotationOk && !speedDropOk) return null

        cooldownUntil = c.impactT + config.cooldownMs
        val reason = buildString {
            append("IMPACT")
            if (rotationOk) append("+ROTATION")
            if (speedDropOk) append("+SUDDEN_STOP")
            append("+STILLNESS")
            if (c.speedBefore == null) append(" (no GPS)")
        }
        return CrashEvent(
            impactTimestampMs = c.impactT,
            peakG = round2(c.peakG),
            peakRotationRadS = round2(peakRotation),
            speedBeforeKmh = c.speedBefore?.let(::round2),
            speedAfterKmh = speedAfter?.let(::round2),
            reason = reason
        )
    }

    private fun maxSpeedBetween(from: Long, to: Long): Double? =
        speeds.filter { it.t in from..to }.maxOfOrNull { it.v }

    private fun lastSpeedTime(): Long? = speeds.lastOrNull()?.t

    companion object {
        const val STANDARD_GRAVITY = 9.80665

        fun magnitude(x: Double, y: Double, z: Double): Double = sqrt(x * x + y * y + z * z)

        private fun round2(v: Double): Double = Math.round(v * 100.0) / 100.0
    }
}
