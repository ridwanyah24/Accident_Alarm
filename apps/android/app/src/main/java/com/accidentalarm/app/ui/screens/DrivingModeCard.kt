package com.accidentalarm.app.ui.screens

import android.Manifest
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.DirectionsCar
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.accidentalarm.app.BuildConfig
import com.accidentalarm.app.data.local.SessionStorage
import com.accidentalarm.app.detection.CrashAlertActivity
import com.accidentalarm.app.detection.CrashAlertController
import com.accidentalarm.app.detection.CrashDetectionService
import com.accidentalarm.app.detection.CrashEvent
import com.accidentalarm.app.ui.theme.*

/**
 * Home-screen control for crash detection ("Driving mode"). Requires a signed-in account
 * with at least one emergency contact, plus location permission (SMS and notification
 * permissions are requested too, but detection still runs without them).
 */
@Composable
fun DrivingModeCard(onNavigateToAuth: () -> Unit, onNavigateToAccount: () -> Unit) {
    val context = LocalContext.current
    val session = remember { SessionStorage(context) }
    val signedIn = session.isSignedIn
    val contactCount = session.contacts.size
    val running by CrashDetectionService.running.collectAsState()
    var missing by remember { mutableStateOf(missingOptionalPermissions(context)) }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { granted ->
        missing = missingOptionalPermissions(context)
        if (granted[Manifest.permission.ACCESS_FINE_LOCATION] == true || hasLocation(context)) {
            CrashDetectionService.start(context)
        }
    }

    // Restore Driving mode if it was on when the app process was last killed.
    LaunchedEffect(Unit) {
        if (session.drivingModeEnabled && !running && signedIn && hasLocation(context)) {
            CrashDetectionService.start(context)
        }
    }

    Card(
        shape = RoundedCornerShape(14.dp),
        colors = CardDefaults.cardColors(containerColor = BgTertiary),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.DirectionsCar, contentDescription = null, tint = if (running) EmergencyEmerald else TextSecondary)
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text("Crash detection (Driving mode)", fontWeight = FontWeight.Bold, color = TextPrimary)
                    Text(
                        if (running) "On — watching for accidents" else "Off",
                        color = if (running) EmergencyEmerald else TextMuted, fontSize = 12.sp
                    )
                }
                Switch(
                    checked = running,
                    enabled = signedIn && contactCount > 0,
                    onCheckedChange = { on ->
                        if (on) permissionLauncher.launch(requestedPermissions())
                        else CrashDetectionService.stop(context)
                    }
                )
            }
            Spacer(Modifier.height(8.dp))
            Text(
                "Uses the accelerometer, gyroscope and GPS. If a crash is detected you get 30 seconds to cancel " +
                    "before your emergency contacts and emergency coordinators receive your time and location.",
                color = TextSecondary, fontSize = 12.sp, lineHeight = 16.sp
            )

            when {
                !signedIn -> {
                    Spacer(Modifier.height(8.dp))
                    Button(onClick = onNavigateToAuth, modifier = Modifier.fillMaxWidth()) { Text("Sign in or create account") }
                }
                contactCount == 0 -> {
                    Spacer(Modifier.height(8.dp))
                    Button(onClick = onNavigateToAccount, modifier = Modifier.fillMaxWidth()) { Text("Add an emergency contact") }
                }
                else -> {
                    Spacer(Modifier.height(4.dp))
                    TextButton(onClick = onNavigateToAccount, contentPadding = PaddingValues(0.dp)) {
                        Text("$contactCount emergency contact${if (contactCount == 1) "" else "s"} · Manage", fontSize = 12.sp)
                    }
                }
            }

            if (running && missing.isNotEmpty()) {
                Text(
                    "Not granted: ${missing.joinToString()}. Alerts may not reach your contacts.",
                    color = EmergencyAmber, fontSize = 12.sp
                )
            }
            if (running && !canUseFullScreen(context)) {
                TextButton(onClick = {
                    if (Build.VERSION.SDK_INT >= 34) {
                        context.startActivity(
                            Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${context.packageName}"))
                        )
                    }
                }) { Text("Allow the alert to show over the lock screen", fontSize = 12.sp, color = EmergencyAmber) }
            }

            if (BuildConfig.DEBUG && signedIn) {
                OutlinedButton(
                    onClick = {
                        CrashAlertController.trigger(
                            context,
                            CrashEvent(
                                impactTimestampMs = System.currentTimeMillis(),
                                peakG = 6.0, peakRotationRadS = 4.0,
                                speedBeforeKmh = 55.0, speedAfterKmh = 0.0,
                                reason = "SIMULATED_TEST"
                            ),
                            null
                        )
                        context.startActivity(Intent(context, CrashAlertActivity::class.java))
                    },
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Simulate crash (debug build only)") }
            }
        }
    }
}

private fun requestedPermissions(): Array<String> = buildList {
    add(Manifest.permission.ACCESS_FINE_LOCATION)
    add(Manifest.permission.ACCESS_COARSE_LOCATION)
    add(Manifest.permission.SEND_SMS)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) add(Manifest.permission.POST_NOTIFICATIONS)
}.toTypedArray()

private fun granted(context: Context, permission: String) =
    ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

private fun hasLocation(context: Context) = granted(context, Manifest.permission.ACCESS_FINE_LOCATION)

private fun missingOptionalPermissions(context: Context): List<String> = buildList {
    if (!granted(context, Manifest.permission.SEND_SMS)) add("SMS")
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !granted(context, Manifest.permission.POST_NOTIFICATIONS)) add("notifications")
}

private fun canUseFullScreen(context: Context): Boolean =
    Build.VERSION.SDK_INT < 34 || context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()
