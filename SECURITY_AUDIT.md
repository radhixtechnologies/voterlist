# Security & Privacy Audit Report

## 1. Access Control & Role Enforcement
- **Backend RBAC Middleware (`requireRole`)**: Enforced on every protected route (`SUPER_ADMIN`, `ADMIN`, `ASSOCIATE_MEMBER`, `VOTER`). Unauthorized access attempts are rejected (`403`) and recorded in `audit_logs` with `result = 'DENIED'` and `request_id`.
- **Jurisdiction & Hierarchy Scoping (`server/utils/scoping.js`)**:
  - `ADMIN` is strictly scoped to Associate Members they manage (`managed_by_admin_id`) and optionally assigned `assigned_district_id` / `assigned_constituency_id`.
  - `ASSOCIATE_MEMBER` is strictly scoped to voters they registered or explicitly assigned jurisdictions; blocked from bulk exports (`403`).
  - `VOTER` is blocked from directory lists (`403`), administrative mobile sync (`403`), and other voters' records (`403`); self-edits respect `portal_settings.allow_voter_self_edit`.

## 2. Privacy & Non-Targeting Compliance
- **Restricted Attribute Filtering**: `religion`, `caste`, `statusColor`, `hasVoteCasted`, and `starVoter` (plus Hindi equivalents `धर्म`, `जाति`, `जाती`, `समर्थन`) are rejected on `PATCH /api/voters/:id`, excluded in `POST /api/mobile/sync/corrections`, and stripped/blocked by `isRestrictedHeader()` during bulk import detection and preview.
- **No Unauthenticated Bulk Endpoints**: No unauthenticated voter search or bulk dump endpoint exists. Mobile endpoints require `SUPER_ADMIN`, `ADMIN`, or `ASSOCIATE_MEMBER` JWTs bound to an active `device_sessions` record and cap page sizes (`<= 100` search, `<= 500` sync batch).
- **Demo Account Protection**: Quick demo account presets in `Navbar.jsx` and `LoginPage.jsx` are gated behind `import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO_SWITCHER === 'true'` and hidden in production builds.

## 3. Infrastructure & Data Integrity Hardening
- **Production Database Fail-Fast**: `server/db.js` no longer falls back to an empty embedded SQLite database when `DATABASE_URL` fails or is absent in production (`NODE_ENV === 'production'`). Connection failures surface safely as HTTP `503` without leaking credentials.
- **File Upload Security**: Bulk imports (`/api/imports/upload`) enforce extension checks (`.xlsx`, `.xls`, `.csv`), size limits (`<= 50 MB` default configurable), magic-byte validation (`PK` ZIP for `.xlsx`, `D0 CF 11 E0` BIFF/XML for `.xls`, NUL-byte rejection for `.csv`), and formula/HTML parsing disabled in `xlsx@0.20.3`.
- **Injection & Header Security**:
  - Parameterized SQL queries across both PostgreSQL (`$1..$N`) and SQLite (`?`).
  - CSV exports sanitize cells via `escapeCsvCell()` to prevent spreadsheet formula injection (`=`, `+`, `-`, `@`).
  - `helmet` security headers enabled across Express responses.
  - Rate limiting applied to web login (`20 req/min/IP`), mobile auth (`20 req/min`), and mobile sync/search (`180 req/min`).
- **Audit Logging Hygiene**: `recordAuditLog()` strips `password`, `password_hash`, `temp_password`, `token`, `refreshToken`, `secret`, `religion`, `caste`, `statusColor`, and `hasVoteCasted` before writing immutable log records alongside `request_id` and `result`.

## 4. Dependency Audit
- `npm audit --omit=dev` verified **0 production dependency vulnerabilities** (`xlsx@0.20.3`, `multer@2.5.0`, `helmet@8.3.0`, `express-rate-limit@8.7.5`, `pdfkit@0.21.0`).
