/**
 * Versioned idempotent database migrations for PostgreSQL (production) and SQLite (local dev).
 */

async function ensureMigrationsTable({ dialect, query }) {
  if (dialect === 'postgres') {
    await query.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
  } else {
    await query.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TEXT DEFAULT (datetime('now'))
      );
    `);
  }
}

async function pgHasColumn(tx, table, column) {
  const row = await tx.get(
    `SELECT 1 as found FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ? AND column_name = ?`,
    table,
    column
  );
  return Boolean(row);
}

async function sqliteGetColumns(tx, table) {
  const rows = await tx.all(`PRAGMA table_info(${table})`);
  return new Set(rows.map(r => r.name));
}

const MIGRATIONS = [
  {
    version: '001',
    name: 'initial_portal_schema',
    async up({ dialect, query }) {
      if (dialect === 'postgres') {
        await query.exec(`
          CREATE TABLE IF NOT EXISTS users (
            id SERIAL PRIMARY KEY,
            login_id TEXT UNIQUE NOT NULL,
            email TEXT UNIQUE,
            mobile TEXT UNIQUE,
            password_hash TEXT NOT NULL,
            name TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER', 'VOTER')),
            status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'INACTIVE', 'SUSPENDED')),
            created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
            managed_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            must_change_password INTEGER DEFAULT 0,
            last_login_at TIMESTAMP,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE IF NOT EXISTS voters (
            id SERIAL PRIMARY KEY,
            user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
            voter_login_id TEXT,
            epic_number TEXT UNIQUE,
            full_name TEXT NOT NULL,
            mobile TEXT,
            gender TEXT CHECK(gender IN ('MALE', 'FEMALE', 'OTHER', 'UNKNOWN')),
            dob DATE,
            age INTEGER,
            address TEXT DEFAULT '',
            ward TEXT DEFAULT '',
            area TEXT DEFAULT '',
            constituency TEXT DEFAULT '',
            district TEXT DEFAULT '',
            state TEXT DEFAULT '',
            associate_member_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            emergency_contact TEXT,
            status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'INACTIVE', 'FLAGGED', 'DECEASED')),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE IF NOT EXISTS audit_logs (
            id SERIAL PRIMARY KEY,
            user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            user_name TEXT,
            user_role TEXT,
            action TEXT NOT NULL,
            target_type TEXT,
            target_id TEXT,
            details TEXT,
            ip_address TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE IF NOT EXISTS portal_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            description TEXT,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
          );
        `);
      } else {
        await query.exec(`
          CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT, login_id TEXT UNIQUE NOT NULL, email TEXT UNIQUE,
            mobile TEXT UNIQUE, password_hash TEXT NOT NULL, name TEXT NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER', 'VOTER')),
            status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'INACTIVE', 'SUSPENDED')),
            created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
            managed_by_admin_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            must_change_password INTEGER DEFAULT 0, last_login_at TEXT,
            created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
          );
          CREATE TABLE IF NOT EXISTS voters (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
            voter_login_id TEXT, epic_number TEXT UNIQUE, full_name TEXT NOT NULL,
            mobile TEXT, gender TEXT CHECK(gender IN ('MALE', 'FEMALE', 'OTHER', 'UNKNOWN')),
            dob TEXT, age INTEGER, address TEXT DEFAULT '', ward TEXT DEFAULT '', area TEXT DEFAULT '',
            constituency TEXT DEFAULT '', district TEXT DEFAULT '', state TEXT DEFAULT '',
            associate_member_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            emergency_contact TEXT, status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'INACTIVE', 'FLAGGED', 'DECEASED')),
            created_at TEXT DEFAULT (datetime('now')), updated_at TEXT DEFAULT (datetime('now'))
          );
          CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            user_name TEXT, user_role TEXT, action TEXT NOT NULL, target_type TEXT, target_id TEXT,
            details TEXT, ip_address TEXT, created_at TEXT DEFAULT (datetime('now'))
          );
          CREATE TABLE IF NOT EXISTS portal_settings (
            key TEXT PRIMARY KEY, value TEXT NOT NULL, description TEXT, updated_at TEXT DEFAULT (datetime('now'))
          );
        `);
      }
    },
  },
  {
    version: '002',
    name: 'centralized_master_data_import_and_mobile_sync',
    async up({ dialect, query }) {
      if (dialect === 'postgres') {
        await query.transaction(async tx => {
          await tx.exec(`
            CREATE TABLE IF NOT EXISTS districts (
              id SERIAL PRIMARY KEY,
              name TEXT UNIQUE NOT NULL,
              name_rom TEXT,
              code TEXT UNIQUE,
              state TEXT NOT NULL DEFAULT 'Bihar',
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS constituencies (
              id SERIAL PRIMARY KEY,
              district_id INTEGER REFERENCES districts(id) ON DELETE CASCADE,
              name TEXT NOT NULL,
              code TEXT,
              constituency_type TEXT NOT NULL DEFAULT 'ASSEMBLY',
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              UNIQUE(district_id, name)
            );
            CREATE TABLE IF NOT EXISTS polling_stations (
              id SERIAL PRIMARY KEY,
              district_id INTEGER REFERENCES districts(id) ON DELETE CASCADE,
              constituency_id INTEGER REFERENCES constituencies(id) ON DELETE SET NULL,
              part_number INTEGER,
              name TEXT NOT NULL,
              name_rom TEXT,
              address TEXT DEFAULT '',
              code TEXT,
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              UNIQUE(district_id, part_number, name)
            );
            CREATE TABLE IF NOT EXISTS polling_parts (
              id SERIAL PRIMARY KEY,
              district_id INTEGER REFERENCES districts(id) ON DELETE CASCADE,
              constituency_id INTEGER REFERENCES constituencies(id) ON DELETE SET NULL,
              polling_station_id INTEGER REFERENCES polling_stations(id) ON DELETE SET NULL,
              part_number INTEGER NOT NULL,
              part_name TEXT DEFAULT '',
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              UNIQUE(district_id, part_number)
            );
            CREATE TABLE IF NOT EXISTS import_jobs (
              id SERIAL PRIMARY KEY,
              job_uuid TEXT UNIQUE NOT NULL,
              original_filename TEXT NOT NULL,
              file_format TEXT NOT NULL,
              file_size_bytes INTEGER NOT NULL DEFAULT 0,
              uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
              uploaded_by_name TEXT,
              column_mapping TEXT,
              duplicate_strategy TEXT NOT NULL DEFAULT 'INSERT_AND_UPDATE',
              batch_size INTEGER NOT NULL DEFAULT 500,
              total_rows INTEGER NOT NULL DEFAULT 0,
              valid_rows INTEGER NOT NULL DEFAULT 0,
              inserted_rows INTEGER NOT NULL DEFAULT 0,
              updated_rows INTEGER NOT NULL DEFAULT 0,
              skipped_rows INTEGER NOT NULL DEFAULT 0,
              invalid_rows INTEGER NOT NULL DEFAULT 0,
              duplicate_rows INTEGER NOT NULL DEFAULT 0,
              conflict_rows INTEGER NOT NULL DEFAULT 0,
              processed_rows INTEGER NOT NULL DEFAULT 0,
              status TEXT NOT NULL DEFAULT 'PREVIEWED',
              cancel_requested INTEGER NOT NULL DEFAULT 0,
              started_at TIMESTAMP,
              completed_at TIMESTAMP,
              duration_ms INTEGER DEFAULT 0,
              error_summary TEXT,
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS import_errors (
              id SERIAL PRIMARY KEY,
              import_job_id INTEGER NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
              row_number INTEGER NOT NULL,
              epic_number TEXT,
              error_type TEXT NOT NULL,
              field_name TEXT,
              error_message TEXT NOT NULL,
              raw_row_json TEXT,
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS data_versions (
              id SERIAL PRIMARY KEY,
              version_number INTEGER UNIQUE,
              change_summary TEXT NOT NULL,
              records_affected INTEGER NOT NULL DEFAULT 0,
              source TEXT NOT NULL DEFAULT 'PORTAL_EDIT',
              actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS device_sessions (
              id SERIAL PRIMARY KEY,
              session_uuid TEXT UNIQUE NOT NULL,
              user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              device_id TEXT NOT NULL,
              device_name TEXT,
              app_version TEXT,
              platform TEXT NOT NULL DEFAULT 'ANDROID',
              refresh_token_hash TEXT NOT NULL,
              last_sync_version INTEGER NOT NULL DEFAULT 0,
              last_sync_at TIMESTAMP,
              status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'REVOKED')),
              expires_at TIMESTAMP NOT NULL,
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
            CREATE TABLE IF NOT EXISTS sync_logs (
              id SERIAL PRIMARY KEY,
              sync_uuid TEXT UNIQUE NOT NULL,
              user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
              device_session_id INTEGER REFERENCES device_sessions(id) ON DELETE SET NULL,
              device_id TEXT,
              direction TEXT NOT NULL CHECK(direction IN ('PULL', 'PUSH_CORRECTION', 'ACK')),
              from_version INTEGER DEFAULT 0,
              to_version INTEGER DEFAULT 0,
              records_sent INTEGER NOT NULL DEFAULT 0,
              records_applied INTEGER NOT NULL DEFAULT 0,
              conflicts_detected INTEGER NOT NULL DEFAULT 0,
              failed_records INTEGER NOT NULL DEFAULT 0,
              status TEXT NOT NULL DEFAULT 'STARTED',
              error_message TEXT,
              duration_ms INTEGER DEFAULT 0,
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
              completed_at TIMESTAMP
            );
          `);

          // Alter existing users & audit_logs safely
          await tx.exec(`
            ALTER TABLE users ADD COLUMN IF NOT EXISTS assigned_district_id INTEGER REFERENCES districts(id) ON DELETE SET NULL;
            ALTER TABLE users ADD COLUMN IF NOT EXISTS assigned_constituency_id INTEGER REFERENCES constituencies(id) ON DELETE SET NULL;
            ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS request_id TEXT;
            ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS result TEXT DEFAULT 'SUCCESS';
          `);

          // Relax legacy NOT NULL / UNIQUE constraints on voters for bulk roll compatibility
          await tx.exec(`
            ALTER TABLE voters ALTER COLUMN voter_login_id DROP NOT NULL;
            ALTER TABLE voters ALTER COLUMN epic_number DROP NOT NULL;
            ALTER TABLE voters ALTER COLUMN mobile DROP NOT NULL;
            ALTER TABLE voters ALTER COLUMN address DROP NOT NULL;
            ALTER TABLE voters ALTER COLUMN ward DROP NOT NULL;
            ALTER TABLE voters ALTER COLUMN area DROP NOT NULL;
            ALTER TABLE voters ALTER COLUMN constituency DROP NOT NULL;
            ALTER TABLE voters ALTER COLUMN district DROP NOT NULL;
            ALTER TABLE voters ALTER COLUMN state DROP NOT NULL;
            ALTER TABLE voters ALTER COLUMN associate_member_id DROP NOT NULL;
            ALTER TABLE voters DROP CONSTRAINT IF EXISTS voters_mobile_key;
            ALTER TABLE voters DROP CONSTRAINT IF EXISTS voters_status_check;
            ALTER TABLE voters ADD CONSTRAINT voters_status_check CHECK (status IN ('ACTIVE', 'INACTIVE', 'FLAGGED', 'DECEASED'));
            ALTER TABLE voters DROP CONSTRAINT IF EXISTS voters_gender_check;
            ALTER TABLE voters ADD CONSTRAINT voters_gender_check CHECK (gender IS NULL OR gender IN ('MALE', 'FEMALE', 'OTHER', 'UNKNOWN'));
          `);

          // Add new centralized & APK-mapped voter columns
          await tx.exec(`
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS source_record_key TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS first_name TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS surname TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS first_name_rom TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS surname_rom TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS full_name_rom TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS relative_first_name TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS relative_surname TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS relative_full_name TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS relation_type TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS house_number TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS section_no TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS section_name TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS section_name_rom TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS village TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS village_rom TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS polling_station_name TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS polling_station_name_rom TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS part_number INTEGER;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS serial_number INTEGER;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS district_rom TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS district_id INTEGER REFERENCES districts(id) ON DELETE SET NULL;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS constituency_id INTEGER REFERENCES constituencies(id) ON DELETE SET NULL;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS polling_station_id INTEGER REFERENCES polling_stations(id) ON DELETE SET NULL;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS polling_part_id INTEGER REFERENCES polling_parts(id) ON DELETE SET NULL;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS qualification TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS occupation TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS is_deceased INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS civic_issue_note TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS civic_department TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS source_type TEXT NOT NULL DEFAULT 'PORTAL';
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS import_job_id INTEGER REFERENCES import_jobs(id) ON DELETE SET NULL;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS source_file TEXT;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS source_sheet INTEGER;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS source_page INTEGER;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS data_version INTEGER NOT NULL DEFAULT 1;
            ALTER TABLE voters ADD COLUMN IF NOT EXISTS last_modified_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
          `);

          await tx.exec(`
            CREATE TABLE IF NOT EXISTS sync_conflicts (
              id SERIAL PRIMARY KEY,
              sync_log_id INTEGER REFERENCES sync_logs(id) ON DELETE CASCADE,
              voter_id INTEGER REFERENCES voters(id) ON DELETE CASCADE,
              epic_number TEXT,
              field_name TEXT NOT NULL,
              client_value TEXT,
              server_value TEXT,
              client_version INTEGER,
              server_version INTEGER,
              resolution_status TEXT NOT NULL DEFAULT 'PENDING' CHECK(resolution_status IN ('PENDING', 'SERVER_WINS', 'CLIENT_APPLIED', 'DISMISSED')),
              resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
              resolved_at TIMESTAMP,
              created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
          `);

          // Unique constraint / index on source_record_key & performance indexes
          await tx.exec(`
            UPDATE voters SET source_record_key = 'EPIC:' || UPPER(epic_number) WHERE source_record_key IS NULL AND epic_number IS NOT NULL;
            CREATE UNIQUE INDEX IF NOT EXISTS idx_voters_source_record_key ON voters(source_record_key);
            CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
            CREATE INDEX IF NOT EXISTS idx_users_login_id ON users(login_id);
            CREATE INDEX IF NOT EXISTS idx_users_managed_by ON users(managed_by_admin_id);
            CREATE INDEX IF NOT EXISTS idx_voters_epic ON voters(epic_number);
            CREATE INDEX IF NOT EXISTS idx_voters_mobile ON voters(mobile);
            CREATE INDEX IF NOT EXISTS idx_voters_full_name ON voters(full_name);
            CREATE INDEX IF NOT EXISTS idx_voters_surname ON voters(surname);
            CREATE INDEX IF NOT EXISTS idx_voters_part_serial ON voters(part_number, serial_number);
            CREATE INDEX IF NOT EXISTS idx_voters_district ON voters(district);
            CREATE INDEX IF NOT EXISTS idx_voters_constituency ON voters(constituency);
            CREATE INDEX IF NOT EXISTS idx_voters_station ON voters(polling_station_name);
            CREATE INDEX IF NOT EXISTS idx_voters_village ON voters(village);
            CREATE INDEX IF NOT EXISTS idx_voters_house ON voters(house_number);
            CREATE INDEX IF NOT EXISTS idx_voters_status ON voters(status);
            CREATE INDEX IF NOT EXISTS idx_voters_import_job ON voters(import_job_id);
            CREATE INDEX IF NOT EXISTS idx_voters_data_version ON voters(data_version);
            CREATE INDEX IF NOT EXISTS idx_voters_updated_at ON voters(updated_at);
            CREATE INDEX IF NOT EXISTS idx_voters_associate ON voters(associate_member_id);
            CREATE INDEX IF NOT EXISTS idx_voters_ward ON voters(ward);
            CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_import_errors_job ON import_errors(import_job_id);
            CREATE INDEX IF NOT EXISTS idx_sync_logs_user ON sync_logs(user_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_device_sessions_user ON device_sessions(user_id, device_id);
          `);
        });
      } else {
        await query.transaction(async tx => {
          await tx.exec(`
            CREATE TABLE IF NOT EXISTS districts (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              name TEXT UNIQUE NOT NULL,
              name_rom TEXT,
              code TEXT UNIQUE,
              state TEXT NOT NULL DEFAULT 'Bihar',
              created_at TEXT DEFAULT (datetime('now')),
              updated_at TEXT DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS constituencies (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              district_id INTEGER REFERENCES districts(id) ON DELETE CASCADE,
              name TEXT NOT NULL,
              code TEXT,
              constituency_type TEXT NOT NULL DEFAULT 'ASSEMBLY',
              created_at TEXT DEFAULT (datetime('now')),
              updated_at TEXT DEFAULT (datetime('now')),
              UNIQUE(district_id, name)
            );
            CREATE TABLE IF NOT EXISTS polling_stations (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              district_id INTEGER REFERENCES districts(id) ON DELETE CASCADE,
              constituency_id INTEGER REFERENCES constituencies(id) ON DELETE SET NULL,
              part_number INTEGER,
              name TEXT NOT NULL,
              name_rom TEXT,
              address TEXT DEFAULT '',
              code TEXT,
              created_at TEXT DEFAULT (datetime('now')),
              updated_at TEXT DEFAULT (datetime('now')),
              UNIQUE(district_id, part_number, name)
            );
            CREATE TABLE IF NOT EXISTS polling_parts (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              district_id INTEGER REFERENCES districts(id) ON DELETE CASCADE,
              constituency_id INTEGER REFERENCES constituencies(id) ON DELETE SET NULL,
              polling_station_id INTEGER REFERENCES polling_stations(id) ON DELETE SET NULL,
              part_number INTEGER NOT NULL,
              part_name TEXT DEFAULT '',
              created_at TEXT DEFAULT (datetime('now')),
              updated_at TEXT DEFAULT (datetime('now')),
              UNIQUE(district_id, part_number)
            );
            CREATE TABLE IF NOT EXISTS import_jobs (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              job_uuid TEXT UNIQUE NOT NULL,
              original_filename TEXT NOT NULL,
              file_format TEXT NOT NULL,
              file_size_bytes INTEGER NOT NULL DEFAULT 0,
              uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
              uploaded_by_name TEXT,
              column_mapping TEXT,
              duplicate_strategy TEXT NOT NULL DEFAULT 'INSERT_AND_UPDATE',
              batch_size INTEGER NOT NULL DEFAULT 500,
              total_rows INTEGER NOT NULL DEFAULT 0,
              valid_rows INTEGER NOT NULL DEFAULT 0,
              inserted_rows INTEGER NOT NULL DEFAULT 0,
              updated_rows INTEGER NOT NULL DEFAULT 0,
              skipped_rows INTEGER NOT NULL DEFAULT 0,
              invalid_rows INTEGER NOT NULL DEFAULT 0,
              duplicate_rows INTEGER NOT NULL DEFAULT 0,
              conflict_rows INTEGER NOT NULL DEFAULT 0,
              processed_rows INTEGER NOT NULL DEFAULT 0,
              status TEXT NOT NULL DEFAULT 'PREVIEWED',
              cancel_requested INTEGER NOT NULL DEFAULT 0,
              started_at TEXT,
              completed_at TEXT,
              duration_ms INTEGER DEFAULT 0,
              error_summary TEXT,
              created_at TEXT DEFAULT (datetime('now')),
              updated_at TEXT DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS import_errors (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              import_job_id INTEGER NOT NULL REFERENCES import_jobs(id) ON DELETE CASCADE,
              row_number INTEGER NOT NULL,
              epic_number TEXT,
              error_type TEXT NOT NULL,
              field_name TEXT,
              error_message TEXT NOT NULL,
              raw_row_json TEXT,
              created_at TEXT DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS data_versions (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              version_number INTEGER UNIQUE,
              change_summary TEXT NOT NULL,
              records_affected INTEGER NOT NULL DEFAULT 0,
              source TEXT NOT NULL DEFAULT 'PORTAL_EDIT',
              actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
              created_at TEXT DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS device_sessions (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              session_uuid TEXT UNIQUE NOT NULL,
              user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
              device_id TEXT NOT NULL,
              device_name TEXT,
              app_version TEXT,
              platform TEXT NOT NULL DEFAULT 'ANDROID',
              refresh_token_hash TEXT NOT NULL,
              last_sync_version INTEGER NOT NULL DEFAULT 0,
              last_sync_at TEXT,
              status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'REVOKED')),
              expires_at TEXT NOT NULL,
              created_at TEXT DEFAULT (datetime('now')),
              updated_at TEXT DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS sync_logs (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              sync_uuid TEXT UNIQUE NOT NULL,
              user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
              device_session_id INTEGER REFERENCES device_sessions(id) ON DELETE SET NULL,
              device_id TEXT,
              direction TEXT NOT NULL CHECK(direction IN ('PULL', 'PUSH_CORRECTION', 'ACK')),
              from_version INTEGER DEFAULT 0,
              to_version INTEGER DEFAULT 0,
              records_sent INTEGER NOT NULL DEFAULT 0,
              records_applied INTEGER NOT NULL DEFAULT 0,
              conflicts_detected INTEGER NOT NULL DEFAULT 0,
              failed_records INTEGER NOT NULL DEFAULT 0,
              status TEXT NOT NULL DEFAULT 'STARTED',
              error_message TEXT,
              duration_ms INTEGER DEFAULT 0,
              created_at TEXT DEFAULT (datetime('now')),
              completed_at TEXT
            );
          `);

          const userCols = await sqliteGetColumns(tx, 'users');
          if (!userCols.has('assigned_district_id')) {
            await tx.exec('ALTER TABLE users ADD COLUMN assigned_district_id INTEGER REFERENCES districts(id) ON DELETE SET NULL;');
          }
          if (!userCols.has('assigned_constituency_id')) {
            await tx.exec('ALTER TABLE users ADD COLUMN assigned_constituency_id INTEGER REFERENCES constituencies(id) ON DELETE SET NULL;');
          }

          const auditCols = await sqliteGetColumns(tx, 'audit_logs');
          if (!auditCols.has('request_id')) {
            await tx.exec('ALTER TABLE audit_logs ADD COLUMN request_id TEXT;');
          }
          if (!auditCols.has('result')) {
            await tx.exec("ALTER TABLE audit_logs ADD COLUMN result TEXT DEFAULT 'SUCCESS';");
          }

          const voterCols = await sqliteGetColumns(tx, 'voters');
          const voterTableDef = await tx.get("SELECT sql FROM sqlite_master WHERE type='table' AND name='voters'");
          const needsRebuild = !voterCols.has('source_record_key') || (voterTableDef?.sql || '').includes('mobile TEXT UNIQUE NOT NULL');

          if (needsRebuild) {
            await tx.exec(`
              CREATE TABLE voters_new (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
                voter_login_id TEXT,
                epic_number TEXT UNIQUE,
                source_record_key TEXT UNIQUE,
                full_name TEXT NOT NULL,
                first_name TEXT,
                surname TEXT,
                first_name_rom TEXT,
                surname_rom TEXT,
                full_name_rom TEXT,
                relative_first_name TEXT,
                relative_surname TEXT,
                relative_full_name TEXT,
                relation_type TEXT,
                mobile TEXT,
                gender TEXT CHECK(gender IS NULL OR gender IN ('MALE', 'FEMALE', 'OTHER', 'UNKNOWN')),
                dob TEXT,
                age INTEGER,
                address TEXT DEFAULT '',
                house_number TEXT,
                section_no TEXT,
                section_name TEXT,
                section_name_rom TEXT,
                village TEXT,
                village_rom TEXT,
                ward TEXT DEFAULT '',
                area TEXT DEFAULT '',
                polling_station_name TEXT,
                polling_station_name_rom TEXT,
                part_number INTEGER,
                serial_number INTEGER,
                constituency TEXT DEFAULT '',
                district TEXT DEFAULT '',
                district_rom TEXT,
                state TEXT DEFAULT '',
                district_id INTEGER REFERENCES districts(id) ON DELETE SET NULL,
                constituency_id INTEGER REFERENCES constituencies(id) ON DELETE SET NULL,
                polling_station_id INTEGER REFERENCES polling_stations(id) ON DELETE SET NULL,
                polling_part_id INTEGER REFERENCES polling_parts(id) ON DELETE SET NULL,
                qualification TEXT,
                occupation TEXT,
                associate_member_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                emergency_contact TEXT,
                status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'INACTIVE', 'FLAGGED', 'DECEASED')),
                is_deceased INTEGER NOT NULL DEFAULT 0,
                civic_issue_note TEXT,
                civic_department TEXT,
                source_type TEXT NOT NULL DEFAULT 'PORTAL',
                import_job_id INTEGER REFERENCES import_jobs(id) ON DELETE SET NULL,
                source_file TEXT,
                source_sheet INTEGER,
                source_page INTEGER,
                data_version INTEGER NOT NULL DEFAULT 1,
                last_modified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
                created_at TEXT DEFAULT (datetime('now')),
                updated_at TEXT DEFAULT (datetime('now'))
              );

              INSERT INTO voters_new (
                id, user_id, voter_login_id, epic_number, source_record_key, full_name,
                mobile, gender, dob, age, address, ward, area, constituency, district, state,
                associate_member_id, emergency_contact, status, source_type, data_version, created_at, updated_at
              )
              SELECT
                id, user_id, voter_login_id, epic_number,
                CASE WHEN epic_number IS NOT NULL THEN 'EPIC:' || UPPER(epic_number) ELSE 'PORTAL:' || id END,
                full_name, mobile, gender, dob, age, COALESCE(address, ''), COALESCE(ward, ''),
                COALESCE(area, ''), COALESCE(constituency, ''), COALESCE(district, ''), COALESCE(state, ''),
                associate_member_id, emergency_contact, status, 'PORTAL', 1, created_at, updated_at
              FROM voters;

              DROP TABLE voters;
              ALTER TABLE voters_new RENAME TO voters;
            `);
          }

          await tx.exec(`
            CREATE TABLE IF NOT EXISTS sync_conflicts (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              sync_log_id INTEGER REFERENCES sync_logs(id) ON DELETE CASCADE,
              voter_id INTEGER REFERENCES voters(id) ON DELETE CASCADE,
              epic_number TEXT,
              field_name TEXT NOT NULL,
              client_value TEXT,
              server_value TEXT,
              client_version INTEGER,
              server_version INTEGER,
              resolution_status TEXT NOT NULL DEFAULT 'PENDING' CHECK(resolution_status IN ('PENDING', 'SERVER_WINS', 'CLIENT_APPLIED', 'DISMISSED')),
              resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
              resolved_at TEXT,
              created_at TEXT DEFAULT (datetime('now'))
            );

            CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
            CREATE INDEX IF NOT EXISTS idx_users_login_id ON users(login_id);
            CREATE INDEX IF NOT EXISTS idx_users_managed_by ON users(managed_by_admin_id);
            CREATE INDEX IF NOT EXISTS idx_voters_epic ON voters(epic_number);
            CREATE INDEX IF NOT EXISTS idx_voters_mobile ON voters(mobile);
            CREATE INDEX IF NOT EXISTS idx_voters_full_name ON voters(full_name);
            CREATE INDEX IF NOT EXISTS idx_voters_surname ON voters(surname);
            CREATE INDEX IF NOT EXISTS idx_voters_part_serial ON voters(part_number, serial_number);
            CREATE INDEX IF NOT EXISTS idx_voters_district ON voters(district);
            CREATE INDEX IF NOT EXISTS idx_voters_constituency ON voters(constituency);
            CREATE INDEX IF NOT EXISTS idx_voters_station ON voters(polling_station_name);
            CREATE INDEX IF NOT EXISTS idx_voters_village ON voters(village);
            CREATE INDEX IF NOT EXISTS idx_voters_house ON voters(house_number);
            CREATE INDEX IF NOT EXISTS idx_voters_status ON voters(status);
            CREATE INDEX IF NOT EXISTS idx_voters_import_job ON voters(import_job_id);
            CREATE INDEX IF NOT EXISTS idx_voters_data_version ON voters(data_version);
            CREATE INDEX IF NOT EXISTS idx_voters_updated_at ON voters(updated_at);
            CREATE INDEX IF NOT EXISTS idx_voters_associate ON voters(associate_member_id);
            CREATE INDEX IF NOT EXISTS idx_voters_ward ON voters(ward);
            CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_import_errors_job ON import_errors(import_job_id);
            CREATE INDEX IF NOT EXISTS idx_sync_logs_user ON sync_logs(user_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_device_sessions_user ON device_sessions(user_id, device_id);
          `);
        });
      }
    },
  },
  {
    version: '003',
    name: 'backfill_master_data_and_default_settings',
    async up({ query }) {
      await query.transaction(async tx => {
        // Ensure initial data version 1 exists
        const existingVersion = await tx.get('SELECT id FROM data_versions LIMIT 1');
        if (!existingVersion) {
          const res = await tx.run(
            `INSERT INTO data_versions (version_number, change_summary, records_affected, source)
             VALUES (1, 'Initial central data baseline', 0, 'MASTER_DATA')`
          );
          if (res.lastInsertRowid && Number(res.lastInsertRowid) !== 1) {
            await tx.run('UPDATE data_versions SET version_number = ? WHERE id = ?', res.lastInsertRowid, res.lastInsertRowid);
          }
        }

        // Backfill districts & constituencies from any existing voters
        const voterLocations = await tx.all(
          `SELECT DISTINCT TRIM(district) as district, TRIM(state) as state, TRIM(constituency) as constituency
           FROM voters
           WHERE district IS NOT NULL AND TRIM(district) != ''`
        );

        for (const loc of voterLocations) {
          const distName = loc.district;
          const stateName = loc.state || 'Bihar';
          let dist = await tx.get('SELECT id FROM districts WHERE LOWER(name) = LOWER(?)', distName);
          if (!dist) {
            const ins = await tx.run(
              'INSERT INTO districts (name, name_rom, state) VALUES (?, ?, ?)',
              distName,
              distName.toLowerCase(),
              stateName
            );
            dist = { id: ins.lastInsertRowid };
          }

          if (loc.constituency) {
            let constRow = await tx.get(
              'SELECT id FROM constituencies WHERE district_id = ? AND LOWER(name) = LOWER(?)',
              dist.id,
              loc.constituency
            );
            if (!constRow) {
              const insC = await tx.run(
                'INSERT INTO constituencies (district_id, name) VALUES (?, ?)',
                dist.id,
                loc.constituency
              );
              constRow = { id: insC.lastInsertRowid };
            }
            await tx.run(
              'UPDATE voters SET district_id = COALESCE(district_id, ?), constituency_id = COALESCE(constituency_id, ?) WHERE LOWER(TRIM(district)) = LOWER(?) AND LOWER(TRIM(constituency)) = LOWER(?)',
              dist.id,
              constRow.id,
              distName,
              loc.constituency
            );
          } else {
            await tx.run(
              'UPDATE voters SET district_id = COALESCE(district_id, ?) WHERE LOWER(TRIM(district)) = LOWER(?)',
              dist.id,
              distName
            );
          }
        }

        // Ensure default portal settings exist without overwriting existing values
        const defaults = [
          ['portal_name', 'CivicPulse Enterprise Voter Portal', 'Public facing portal title'],
          ['election_title', '2026 General Electoral Roll & Management', 'Active election cycle'],
          ['require_epic', 'true', 'Mandate EPIC Voter ID number during registration'],
          ['allow_voter_self_edit', 'true', 'Allow voters to update permitted contact fields'],
          ['support_email', 'support@civicpulse.org', 'Helpdesk contact email'],
          ['support_phone', '+91 1800 233 4567', 'Helpline toll-free phone number'],
          ['registration_status', 'OPEN', 'Portal registration status (OPEN/CLOSED/MAINTENANCE)'],
          ['android_min_app_version', '2.0.0', 'Minimum supported Android client version'],
          ['sync_batch_limit', '500', 'Default page size for Android incremental synchronization'],
          ['max_import_file_mb', '50', 'Maximum allowed bulk import upload size in MB'],
        ];

        for (const [k, v, desc] of defaults) {
          await tx.run(
            `INSERT INTO portal_settings (key, value, description)
             VALUES (?, ?, ?)
             ON CONFLICT(key) DO NOTHING`,
            k,
            v,
            desc
          );
        }
      });
    },
  },
];

export async function runMigrations({ dialect, query }) {
  await ensureMigrationsTable({ dialect, query });
  const appliedRows = await query.all('SELECT version FROM schema_migrations');
  const applied = new Set(appliedRows.map(r => r.version));

  for (const migration of MIGRATIONS) {
    if (applied.has(migration.version)) continue;
    console.log(`Applying DB migration ${migration.version}: ${migration.name} (${dialect})...`);
    await migration.up({ dialect, query });
    await query.run(
      'INSERT INTO schema_migrations (version, name) VALUES (?, ?)',
      migration.version,
      migration.name
    );
  }
}
