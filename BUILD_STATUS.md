# Build Status: AccidentAlarm

**Date:** December 3, 2026  
**Status:** Local API, worker, dashboard, and Android debug APK builds pass; Android device QA and production-readiness work remain incomplete.

## Crash Detection, Countdown & Emergency Contacts (December 3, 2026)

Implements the remaining project objectives: automatic accident detection, a false-alarm countdown, reporter registration with emergency contacts, and SMS / mobile-data alerts.

- **Android crash detection (Driving mode).** A user-started foreground service (`detection/CrashDetectionService.kt`) feeds the accelerometer, gyroscope and GPS speed into `detection/CrashDetector.kt`. It triggers when **all** hold: impact >= 4 g while the vehicle was moving (>= 15 km/h in the last 10 s); a gyroscope spike >= 3 rad/s within +/-1 s **or** a sudden stop (>= 20 -> < 5 km/h); then ~3 s of stillness after a 1.5 s settle period. Without GPS, a rotation spike is required. Thresholds live in `DetectionConfig` and **still need calibration on real phones and vehicles**.
- **30 s cancel countdown.** `CrashAlertController` runs the countdown in the app process (not the screen), with alarm sound, vibration, a lock-screen full-screen alert (`CrashAlertActivity`) and notification actions ("I'm OK - cancel", "Send help now"). If the screen never appears, the alert is still sent.
- **Alert delivery.** On expiry the phone texts every emergency contact directly with `SmsManager` (works without data), then posts an `AUTO_DETECTED` incident (time, GPS, sensor readings) to the API. If offline, WorkManager retries with the same idempotency key. Cancelling records a `FALSE_ALARM` incident; nobody is notified.
- **Accounts & contacts.** `POST /auth/register` (REPORTER only), `PATCH /me/profile`, `GET/POST/PATCH/DELETE /me/contacts` (owner-only, max 5, E.164 validation). The app caches contacts in encrypted preferences so SMS works offline.
- **Server SMS.** Auto-detected incidents queue one SMS per contact (skipped and recorded as `SENT` when the phone already texted them). The worker sends through `SMS_PROVIDER=twilio|africastalking`, falling back to the simulated logger when unset.
- **Data model.** New `ReportSource` enum, `FALSE_ALARM` status, `emergency_contacts` table, and recipient/message columns on `notification_deliveries` (migration `20261203000000_crash_detection_contacts`).
- **Dashboard.** Badges for every status (UNVERIFIED, DUPLICATE, CANCELLED and FALSE_ALARM were unstyled), an Auto-detected badge and source filter, a sensor-readings panel with the emergency contacts notified, buttons for every valid status transition, Auto-detected / False-alarm metrics, an "App Users" tab, and SMS recipients in the Alert Outbox. Reporter accounts cannot sign in to the dashboard and are excluded from the staff list.

| Check | Result | Notes |
|---|---|---|
| `npm run build` | Passed | Contracts, API, worker, dashboard. |
| `npm test -- --runInBand` | Passed | 5 suites, 67 tests (25 in `tests/crash-detection.test.ts`). |
| Android `testDebugUnitTest assembleDebug` | Passed | 19 unit tests incl. 10 in `CrashDetectorTest` (real crash, sudden stop, phone dropped while stationary, hard braking, pothole, phone handled after impact, no GPS, countdown, SMS text). |
| On-device QA | Not done | No device connected. Use the debug-only "Simulate crash" button on Home, or emulator Extended controls -> Virtual sensors. |
| Supabase migration | Pending | Run `prisma migrate deploy` to apply `20261203000000_crash_detection_contacts`. |

Notes:
- Android 14+ only shows the lock-screen alert if the user allows full-screen notifications. The Home card links to that setting; the countdown notification still runs without it.
- Server SMS needs a real provider account and a sender ID approved for the target country.

## Completed and Verified

- API authentication, server-side RBAC, incident submission/idempotency, guest status access, triage, status lifecycle, and worker behavior are covered by Jest.
- Dashboard uses explicit staff sign-in, restores existing sessions, gates staff API polling on authentication, and no longer has automatic demo login or a role-switch shortcut.
- Vite transforms the linked CommonJS shared-contract package correctly; the previous missing runtime export warnings are resolved.
- Notification worker now schedules failed delivery retries using the calculated bounded exponential backoff instead of immediately retrying them.
- Android report location no longer begins with fabricated coordinates. The flow requests foreground location permission, supports validated manual coordinates plus a landmark, requires a selected location before review/submission, and reuses an idempotency key after a failed attempt.
- Android coordinate validation tests now call the production validation helper directly.
- Added a Prisma-backed PostgreSQL store, initial schema migration, production-only admin bootstrap, and Render/Vercel deployment configuration for Supabase-backed hosting.
- Configured Vercel Services for a public Vite dashboard and Express API, with same-domain API and health rewrites and a serverless API entrypoint.
- Connected to the supplied Supabase Session pooler. Its existing public tables matched the Prisma schema; the initial migration was baselined without altering application tables or records.

## Verification

| Check | Result | Notes |
|---|---|---|
| `npm run build` | Passed | Contracts, API, worker, dashboard; Vite emits a non-blocking CJS Node API deprecation notice. |
| `npx jest --config jest.config.js --runInBand` | Passed | 3 suites, 22 tests. Added /auth/login route alias and URL normalization. |
| Dashboard browser smoke test | Passed | Unauthenticated page shows staff sign-in; seeded dispatcher login succeeds; sign-out returns to sign-in; authenticated queue API returns 2 seeded incidents. |
| Android `testDebugUnitTest assembleDebug` | Passed | Gradle 8.7; 9 Android unit tests passed. Debug APK: `apps/android/app/build/outputs/apk/debug/app-debug.apk` (18 MB). |
| Android device availability | Not available | `adb devices -l` found no connected emulator or device, so install and runtime acceptance testing remain pending. |
| `npm run build` | Passed | Contracts, API with Prisma generation, worker, and Vercel dashboard build. |
| `npm test -- --runInBand` | Passed | 3 suites, 21 tests. |
| Supabase Prisma migration | Passed | Existing schema matched the initial migration; marked `20261019000000_init` applied. `prisma migrate deploy` reports no pending migrations. |
| Render API build/start | Build and migration passed; startup blocked by admin secret | Render reports `INITIAL_ADMIN_PASSWORD` is shorter than 12 characters. Bootstrap now only requires that secret when creating the first admin; set a unique 12+ character password in Render for initial provisioning. |
| Vercel Services API runtime | Handler fixed; configuration missing | Logs for the latest deployment report missing one or more of `DATABASE_URL`, `AUTH_SECRET`, `GUEST_TOKEN_SECRET`, `INITIAL_ADMIN_EMAIL`. Project settings currently list only `VITE_API_BASE_URL`. Add API environment variables in Vercel, redeploy, then verify `/health/ready` and login. |

## Remaining MVP and Release Work

- Configure a production SMS provider (`SMS_PROVIDER` + credentials) and replace the simulated FCM/email providers; verify delivery.
- Calibrate crash-detection thresholds on physical devices and vehicles (`DetectionConfig`).
- Complete Android reporter requirements: optional photo evidence/upload, unknown values for counts and hazards, draft preservation after recoverable failures, and wired public emergency configuration.
- Verify emergency helpline numbers and agency details with the deployment authority; do not treat seeded/demo values as verified operational contacts.
- Configure HTTPS and production secrets; remove seeded development credentials/data for deployed environments.
- Configure Vercel Root Directory `.` and set `DATABASE_URL`, `AUTH_SECRET`, `GUEST_TOKEN_SECRET`, and `INITIAL_ADMIN_EMAIL`; set `INITIAL_ADMIN_PASSWORD` (12+ characters) until the initial admin is provisioned. Deploy and verify `/health/ready`.
- The Vercel Services config does not deploy the background notification worker; host it separately if notification processing is required.
- Provision verified agency records before testing assignment workflows; production intentionally does not seed demo agencies or incidents.
- Run on-device permission/location/retry QA. Add end-to-end acceptance checks for reporter-to-dispatcher-to-responder workflows and accessibility/low-bandwidth states.
- Review Docker configuration and provide the referenced service Dockerfiles before treating Compose as a runnable deployment.

## Operational Caveats

- Android Kotlin compilation, unit tests, and debug APK assembly pass. No Android device/emulator is connected for runtime QA. The debug APK is for testing only and does not establish production readiness.
- The in-memory backend and seeded accounts are development-only; simulated notification channels and unverified emergency contacts must not be used as a live emergency response service.
- The dashboard and backend builds passing do not by themselves establish production readiness or validate actual emergency response operations.
- On Render Free, migrations run as part of service startup because pre-deploy commands are unsupported; this delays each cold start. Review migration/startup behavior before production use.