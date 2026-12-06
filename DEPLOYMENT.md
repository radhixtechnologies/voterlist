# Deployment & Operations Guide

The Voter Management System uses a unified centralized architecture:
- **Frontend**: React 18 + Vite + Tailwind CSS deployed on **Vercel** (`dist/`).
- **Backend API**: Node.js (`>=22`) + Express deployed on **Render** (`render.yaml`).
- **Central Database**: **PostgreSQL** (`DATABASE_URL`). Local development uses embedded `sql.js` (`data/voter_portal.db`) only when `NODE_ENV !== 'production'` and `DATABASE_URL` is unset.

---

## 1. Required Environment Variables

### Backend (Render Web Service)
| Variable | Required | Description |
| :--- | :--- | :--- |
| `NODE_ENV` | Yes | Set to `production` |
| `DATABASE_URL` | Yes | PostgreSQL connection string (`postgresql://...`). Production refuses silent SQLite fallback if missing or unreachable. |
| `DATABASE_SSL` | Yes | `"false"` for Render private network DB, `"true"` for external SSL PostgreSQL |
| `DATABASE_POOL_MAX` | Optional | Connection pool size (default `10`; recommended `5` on Render starter) |
| `JWT_SECRET` | Yes | Long random secret (`>= 32` chars) for web & mobile JWT signing |
| `MOBILE_JWT_SECRET` | Optional | Separate JWT secret if desired (defaults to `JWT_SECRET`) |
| `CORS_ORIGIN` | Yes | Comma-separated allowed frontend origins (e.g., `https://voterlistproject.vercel.app`) |
| `ALLOW_EMBEDDED_SQLITE` | No | Keep `"false"` (or unset) in production so PG failures fail loudly (`503`) |

### Frontend (Vercel)
| Variable | Required | Description |
| :--- | :--- | :--- |
| `VITE_API_URL` | Yes | Render API origin without trailing slash (e.g., `https://voterlist-api.onrender.com`) |
| `VITE_ENABLE_DEMO_SWITCHER` | No | Keep `"false"` (or unset) in production so demo credentials are hidden |

---

## 2. Database Migrations

Migrations are tracked in `schema_migrations` (`001_initial_portal_schema`, `002_centralized_master_data_import_and_mobile_sync`, `003_backfill_master_data_and_default_settings`) and execute idempotently:

- **Automatic on startup**: `ensureDatabase()` runs `runMigrations()` when the Express server initializes.
- **Explicit CLI migration** (recommended before/during Render deploy):
  ```bash
  npm run migrate
  ```
- **Initial Production Super Admin Bootstrap** (one-time on empty database; never run `npm run seed` in production):
  Set `BOOTSTRAP_ADMIN_LOGIN_ID`, `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_PASSWORD` (`>= 14` chars), run:
  ```bash
  npm run bootstrap:admin
  ```
  Remove the `BOOTSTRAP_ADMIN_*` environment variables immediately after bootstrapping.

---

## 3. Deploy Backend & PostgreSQL on Render

1. Connect the GitHub repository to Render using `render.yaml`.
2. Ensure `voterlist-postgres` and `voterlist-api` are created in the same region (`singapore`).
3. Verify `buildCommand: npm ci && npm run build` and `startCommand: npm start`.
4. Set `CORS_ORIGIN` to the exact Vercel frontend origin (e.g., `https://voterlistproject.vercel.app`).
5. Health check path: `/api/health` (returns HTTP `200` when PostgreSQL responds to `SELECT 1`, and HTTP `503` with `status: "degraded"` if PostgreSQL is unreachable).
6. Mobile health check: `/api/mobile/health` (verifies DB connectivity and returns `serverDataVersion`).

---

## 4. Deploy Frontend on Vercel

1. Import the repository in Vercel with build command `npm run build` and output directory `dist`.
2. Configure `VITE_API_URL` pointing to your Render backend URL.
3. Ensure `VITE_ENABLE_DEMO_SWITCHER` is NOT set to `"true"` in production.
4. `vercel.json` handles SPA routing (`/(.*) -> /index.html`).

---

## 5. Automated Backups & Restore

- Enable **Render PostgreSQL automated daily backups / Point-in-Time Recovery** in the database service settings.
- Manual logical backup before major bulk imports or schema upgrades:
  ```bash
  pg_dump "$DATABASE_URL" --format=custom --no-owner --file="backup_$(date +%F_%H%M).dump"
  ```
- Restore into a staging/recovery database:
  ```bash
  pg_restore --dbname="$TARGET_DATABASE_URL" --clean --if-exists --no-owner backup_YYYY-MM-DD_HHMM.dump
  ```

---

## 6. Rollback Procedure

1. **Application Rollback**: Re-deploy the previous stable commit/release in Render and Vercel dashboards.
2. **Import Rollback**: Every bulk-imported voter row stores `import_job_id` and `data_version`. To inspect or revert an erroneous batch, filter in the Directory by `Import Batch` or run a verified SQL transaction targeting `WHERE import_job_id = <id> AND source_type = 'IMPORT'`.
3. **Database Rollback**: Restore the pre-change `pg_dump` snapshot or Render point-in-time recovery backup if schema changes must be reverted.
