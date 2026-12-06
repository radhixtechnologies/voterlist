# Android Application Integration & Rebuild Guide

## 1. Existing APK Audit Summary (`Jai Anant Anuj.apk`)

Inspection of `Jai Anant Anuj.apk` (`com.myelection.offline`, version `1.0-offline.7`, React Native + Hermes v96 bytecode):
- **Bundled SQLite Database**: `assets/www/voterlist.db` (80.3 MB) with single table `burarii` (85,423 records across Patna, Nalanda, Nawada; 120 parts; 118 polling stations).
- **Hardcoded Legacy Backend**: `https://thegamechanger.co.in/nirajMlc/login.php` and `/upload.php` uploading unsynced rows (`synced = 0`).
- **Existing Verified Capabilities to Preserve**:
  - Offline SQLite search (Hindi/Devanagari & Romanized phonetic names, EPIC, surname, part/booth, serial number, village, house number, age summary).
  - Voter details view, WhatsApp link integration (`https://wa.me/`), PDF viewer (`ourProduct.pdf`), Hindi thermal slip printing (`BluetoothEscposPrinter` / `printHindiAsImage`).
- **Why Source Rebuild is Required**:
  - Only the compiled APK (`classes.dex` + Hermes `index.android.bundle`) is present in the workspace; React Native source code is unavailable.
  - A server-side update cannot automatically modify an already-installed APK pointing at `thegamechanger.co.in/nirajMlc/*.php`.
  - Additionally, the legacy APK collected prohibited fields (`religion`, `caste`, `statusColor` political support percentages, and `hasVoteCasted` polling-day tracking) which must be removed in the compliant v2.0.0 rebuild.

---

## 2. Centralized Android REST API Specification

Base URL: `https://<your-render-api-domain>`

### Authentication & Session Lifecycle
| Endpoint | Method | Purpose | Auth |
| :--- | :--- | :--- | :--- |
| `/api/mobile/health` | `GET` | API & DB health + `serverDataVersion` + `minAppVersion` | Public |
| `/api/mobile/auth/login` | `POST` | Staff login (`identifier`, `password`, `deviceId`, `deviceName`, `appVersion`). Blocks `VOTER` role (403). Returns 2h JWT + 30d rotating `refreshToken`. | Public (Rate-limited) |
| `/api/mobile/auth/refresh` | `POST` | Rotates `refreshToken` + `deviceId` and returns new JWT & `refreshToken`. | Public (Rate-limited) |
| `/api/mobile/auth/logout` | `POST` | Revokes active `device_sessions` row immediately. | Bearer JWT |

### Voter Search & Master Data (Role-Scoped & Paginated)
| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/api/mobile/voters/search` | `GET` | Server-side search (`q`, `name`, `epic`, `surname`, `partNumber`, `serialNumber`, `district`, `pollingStation`, `village`, `houseNumber`, `page`, `limit <= 100`). Returns both normalized & `burarii`-compatible fields (`EPIC_NO`, `PART_NO`, `SLNOINPART`, `FULL_NAME_V1`, `PSBUILDING_NAME_V1`, etc.). |
| `/api/mobile/voters/:id` | `GET` | Fetch single authorized voter by numeric `id` or `EPIC_NO`. |
| `/api/mobile/districts` | `GET` | Authorized districts with record counts. |
| `/api/mobile/parts` | `GET` | Authorized part numbers and polling stations. |
| `/api/mobile/parts/:partNumber/voters` | `GET` | Paginated voters in a part ordered by `serial_number`. |

### Incremental Offline Synchronization
| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/api/mobile/sync/version` | `GET` | Returns `serverDataVersion`, `totalAuthorizedRecords`, `pendingChanges` since `?sinceVersion=N`. |
| `/api/mobile/sync/changes` | `GET` | Paginated pull sync (`?sinceVersion=N&page=1&limit=200&deviceId=...`). Returns only changed/added records where `data_version > sinceVersion`. |
| `/api/mobile/sync/status` | `POST` | Device reports batch completion (`deviceId`, `syncedVersion`, `recordsApplied`, `failedRecords`, `status`). Updates `device_sessions.last_sync_version`. |
| `/api/mobile/sync/corrections` | `POST` | Pushes permitted offline administrative corrections (`mobile`, `address`, `house_number`, `village`, `is_deceased`, `civic_issue_note`, `civic_department`). Rejects restricted fields (`religion`, `caste`, `statusColor`, `hasVoteCasted`). Central DB is authoritative on `data_version` conflicts and logs them in `sync_conflicts`. |
| `/api/mobile/sync/history` | `GET` | Sync history for operator/device. |
| `/api/mobile/sync/retry` | `POST` | Re-initializes failed sync from `fromVersion`. |

---

## 3. New Centralized Android Application (`mobile-app/`)

A new production React Native (Expo SDK 58) Android application has been built inside `mobile-app/` and wired directly to `/api/mobile/*`:

### Implemented Architecture
- `mobile-app/app.json`: Android package `com.civicpulse.votermanagement` (`versionCode: 2`, permissions `INTERNET`, `ACCESS_NETWORK_STATE`, `expo-sqlite`, `expo-secure-store`, `expo-sharing`).
- `mobile-app/src/config/apiConfig.js`: Persistent AsyncStorage server URL configuration (`EXPO_PUBLIC_API_URL` or user-editable endpoint on Login screen; Android Emulator default `http://10.0.2.2:5000`).
- `mobile-app/src/db/localDb.js`: Offline SQLite database (`civicpulse_voters.db` via `expo-sqlite`) storing normalized `voters`, `sync_meta`, `pending_corrections`, and `sync_history_local` with indexes on EPIC, part/serial, surname, name, village, district, and `data_version`. Strictly omits `religion`, `caste`, `statusColor`, `hasVoteCasted`, and `starVoter`.
- `mobile-app/src/services/apiClient.js`: Secure JWT + refresh-token persistence via `expo-secure-store` (with AsyncStorage fallback), persistent device ID, automatic 401 refresh rotation (`/api/mobile/auth/refresh`), health probe, remote search, and sync endpoints.
- `mobile-app/src/services/syncEngine.js`: Sequential sync engine that first pushes queued offline permitted corrections (`POST /api/mobile/sync/corrections` with conflict detection), then pulls paginated incremental changes (`GET /api/mobile/sync/changes?sinceVersion=N`), commits local version atomically after all pages finish, and reports completion via `POST /api/mobile/sync/status`.
- `mobile-app/src/utils/slipFormatter.js` & `mobile-app/src/services/slipService.js`: Bilingual (Hindi/Devanagari + English) HTML Voter Slip printing (`expo-print` / Android Print & Bluetooth Print Service), PDF export & share (`expo-sharing`), WhatsApp slip sharing (`wa.me`), and compact thermal slip text sharing.
- `mobile-app/src/screens/`:
  - `LoginScreen.js`: Staff sign-in (`SUPER_ADMIN`, `ADMIN`, `ASSOCIATE_MEMBER`), live `/api/mobile/health` server URL tester.
  - `HomeScreen.js`: Online/offline status, server vs local `data_version`, synced voter counts, pending uploads, quick sync trigger, and account/local-wipe sign out.
  - `SearchScreen.js`: Switchable Offline SQLite / Live Central API search across Name, Roman Name, EPIC, Surname, Part No, Serial No, Village, House No, and District.
  - `BoothsScreen.js` & `PartVotersScreen.js`: Part & Polling Station directory and serial-ordered voter roll.
  - `VoterDetailsScreen.js`: Full voter record, WhatsApp/Print/PDF/Thermal slip actions, and permitted field correction form (`mobile`, `house_number`, `village`, `address`, `civic_issue_note`, `civic_department`, `is_deceased`).
  - `SyncScreen.js`: Version dashboard, progress indicator, pending queue status, device & server sync logs, and failed-sync retry.
  - `AnalyticsScreen.js`: Strictly non-political booth-wise age brackets and top surname summary.

### Running & Building the Android APK
1. **Install dependencies**:
   ```bash
   cd mobile-app
   npm install
   ```
2. **Verify JS Bundle & Unit Tests**:
   ```bash
   node --test tests/mobile_sync_unit.test.js
   EXPO_NO_TELEMETRY=1 npx expo export --platform android
   ```
3. **Run in Development (Expo Go / Emulator / USB Device)**:
   ```bash
   npx expo start
   ```
4. **Build Standalone APK (Local Android SDK / Gradle or EAS)**:
   - Configure `EXPO_PUBLIC_API_URL=https://<your-backend-domain>` in `mobile-app/.env` before building for production.
   - Local Gradle APK build (requires JDK 17+ & Android SDK):
     ```bash
     cd mobile-app
     npx expo prebuild --platform android
     cd android
     ./gradlew assembleRelease
     ```
     Output APK: `mobile-app/android/app/build/outputs/apk/release/app-release.apk`
   - Or Cloud Build via EAS: `npx eas build -p android --profile preview`
