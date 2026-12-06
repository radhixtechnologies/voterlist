import 'dotenv/config';
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs from 'sql.js';
import bcrypt from 'bcryptjs';
import { runMigrations } from './migrations/index.js';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

let pool = null;
let sqlite = null;
let sqliteDbPath = null;
let isConnectedPostgres = false;
let lastDbError = null;
let inTransaction = false;
let sqliteTxQueue = Promise.resolve();

const TABLES_WITHOUT_ID_PK = new Set(['portal_settings', 'schema_migrations']);

export function getDialect() {
  return isConnectedPostgres ? 'postgres' : 'sqlite';
}

export function getActiveDbType() {
  if (isConnectedPostgres) return 'PostgreSQL (Cloud)';
  if (process.env.DATABASE_URL) return 'PostgreSQL (Disconnected)';
  return 'SQLite (Local Development)';
}

export async function getDatabaseHealth() {
  const start = Date.now();
  try {
    if (isConnectedPostgres && pool) {
      await pool.query('SELECT 1');
      return {
        status: 'healthy',
        type: 'PostgreSQL',
        connected: true,
        latencyMs: Date.now() - start,
        pool: {
          total: pool.totalCount,
          idle: pool.idleCount,
          waiting: pool.waitingCount,
        },
        error: null,
      };
    }
    if (sqlite && !process.env.DATABASE_URL) {
      const stmt = sqlite.prepare('SELECT 1');
      stmt.step();
      stmt.free();
      return {
        status: 'healthy',
        type: 'SQLite (Local Dev)',
        connected: true,
        latencyMs: Date.now() - start,
        pool: null,
        error: null,
      };
    }
    return {
      status: 'unhealthy',
      type: process.env.DATABASE_URL ? 'PostgreSQL' : 'Unconfigured',
      connected: false,
      latencyMs: Date.now() - start,
      pool: null,
      error: lastDbError || 'Database not initialized',
    };
  } catch (err) {
    return {
      status: 'unhealthy',
      type: isConnectedPostgres ? 'PostgreSQL' : 'SQLite',
      connected: false,
      latencyMs: Date.now() - start,
      pool: null,
      error: sanitizeDbError(err),
    };
  }
}

function sanitizeDbError(err) {
  if (!err) return 'Unknown database error';
  const msg = String(err.message || err);
  return msg.replace(/postgres(?:ql)?:\/\/[^\s]+/gi, 'postgresql://[REDACTED]');
}

function saveSqliteDisk() {
  if (inTransaction) return;
  if (sqlite && sqliteDbPath) {
    try {
      const data = sqlite.export();
      fs.mkdirSync(path.dirname(sqliteDbPath), { recursive: true });
      fs.writeFileSync(sqliteDbPath, Buffer.from(data));
    } catch {
      // Ignore write errors in read-only environments
    }
  }
}

async function initializeSqlite() {
  const wasmCandidatePaths = [
    path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    path.join(__dirname, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
  ];
  const validWasmPath = wasmCandidatePaths.find(p => fs.existsSync(p));

  const SQL = await initSqlJs({
    locateFile: (file) => (validWasmPath && file.endsWith('.wasm') ? validWasmPath : file),
  });

  const defaultPath = process.env.VERCEL
    ? path.join('/tmp', 'voter_portal.db')
    : path.join(__dirname, '..', 'data', 'voter_portal.db');
  sqliteDbPath = process.env.SQLITE_DATABASE_PATH
    ? path.resolve(process.env.SQLITE_DATABASE_PATH)
    : defaultPath;

  const repoDbPath = path.join(__dirname, '..', 'data', 'voter_portal.db');

  if (fs.existsSync(sqliteDbPath)) {
    const filebuffer = fs.readFileSync(sqliteDbPath);
    sqlite = new SQL.Database(filebuffer);
  } else if (fs.existsSync(repoDbPath) && sqliteDbPath === defaultPath) {
    const filebuffer = fs.readFileSync(repoDbPath);
    sqlite = new SQL.Database(filebuffer);
    saveSqliteDisk();
  } else {
    sqlite = new SQL.Database();
  }

  sqlite.run('PRAGMA foreign_keys = ON;');
  isConnectedPostgres = false;
}

async function seedSqliteDemoIfEmpty() {
  if (process.env.NODE_ENV === 'production') return;

  const checkStmt = sqlite.prepare('SELECT COUNT(*) as c FROM users');
  let userCount = 0;
  if (checkStmt.step()) {
    userCount = checkStmt.getAsObject().c;
  }
  checkStmt.free();

  if (userCount > 0) return;

  const defaultHash = bcrypt.hashSync('Password@123', 10);
  const tempHash = bcrypt.hashSync('Vote#8921', 10);
  sqlite.exec(`
    INSERT INTO users (id, login_id, email, mobile, password_hash, name, role, status, must_change_password)
    VALUES (1, 'superadmin', 'superadmin@civicpulse.org', '9800000001', '${defaultHash}', 'Dr. Alexander Vance (Super Admin)', 'SUPER_ADMIN', 'ACTIVE', 0);
    INSERT INTO users (id, login_id, email, mobile, password_hash, name, role, status, created_by, must_change_password)
    VALUES (2, 'admin.metro', 'admin.metro@civicpulse.org', '9800000002', '${defaultHash}', 'Rajesh Sharma (Admin - Metro)', 'ADMIN', 'ACTIVE', 1, 0);
    INSERT INTO users (id, login_id, email, mobile, password_hash, name, role, status, created_by, managed_by_admin_id, must_change_password)
    VALUES (3, 'assoc.rahul', 'rahul.verma@civicpulse.org', '9800000011', '${defaultHash}', 'Rahul Verma', 'ASSOCIATE_MEMBER', 'ACTIVE', 1, 2, 0);
    INSERT INTO users (id, login_id, email, mobile, password_hash, name, role, status, created_by, must_change_password)
    VALUES (4, 'VOTER10025', 'arjun@example.com', '9876543210', '${defaultHash}', 'Arjun Mehta', 'VOTER', 'ACTIVE', 3, 0);
    INSERT INTO users (id, login_id, email, mobile, password_hash, name, role, status, created_by, must_change_password)
    VALUES (5, 'VOTER10026', 'kavita@example.com', '9876543211', '${tempHash}', 'Kavita Reddy', 'VOTER', 'ACTIVE', 3, 1);

    INSERT OR IGNORE INTO districts (id, name, name_rom, code, state)
    VALUES (1, 'South District', 'south district', 'DL-S', 'Delhi NCT'),
           (2, 'East District', 'east district', 'DL-E', 'Delhi NCT');

    INSERT OR IGNORE INTO constituencies (id, district_id, name, code, constituency_type)
    VALUES (1, 1, 'South Delhi Metro', 'AC-SDM', 'ASSEMBLY'),
           (2, 2, 'East Delhi Metro', 'AC-EDM', 'ASSEMBLY');

    INSERT INTO voters (user_id, voter_login_id, epic_number, source_record_key, full_name, mobile, gender, dob, age, address, ward, area, constituency, district, state, district_id, constituency_id, associate_member_id, source_type, data_version, status)
    VALUES (4, 'VOTER10025', 'EPIC-ND-104921', 'EPIC:EPIC-ND-104921', 'Arjun Mehta', '9876543210', 'MALE', '1992-05-14', 33, 'Flat 402, Royal Residency, Sector 14', 'Ward 04 - Metro South', 'Sector 14 Garden', 'South Delhi Metro', 'South District', 'Delhi NCT', 1, 1, 3, 'PORTAL', 1, 'ACTIVE');
    INSERT INTO voters (user_id, voter_login_id, epic_number, source_record_key, full_name, mobile, gender, dob, age, address, ward, area, constituency, district, state, district_id, constituency_id, associate_member_id, source_type, data_version, status)
    VALUES (5, 'VOTER10026', 'EPIC-ND-104922', 'EPIC:EPIC-ND-104922', 'Kavita Reddy', '9876543211', 'FEMALE', '1998-11-20', 27, 'B-12/4, Greenfield Enclave', 'Ward 02 - Metro East', 'Greenfield Colony', 'East Delhi Metro', 'East District', 'Delhi NCT', 2, 2, 3, 'PORTAL', 1, 'ACTIVE');
  `);
  saveSqliteDisk();
}

export async function initDatabase() {
  const hasDatabaseUrl = Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim());
  const isProd = process.env.NODE_ENV === 'production';

  if (hasDatabaseUrl) {
    try {
      pool = new Pool({
        connectionString: process.env.DATABASE_URL,
        ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
        max: Number(process.env.DATABASE_POOL_MAX || 10),
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
      });
      await pool.query('SELECT 1');
      isConnectedPostgres = true;
      lastDbError = null;
      await runMigrations({ dialect: 'postgres', query });
      console.log('Connected to PostgreSQL and verified migrations successfully.');
      return;
    } catch (pgError) {
      isConnectedPostgres = false;
      lastDbError = sanitizeDbError(pgError);
      try { if (pool) await pool.end(); } catch {}
      pool = null;
      console.error('CRITICAL: PostgreSQL connection or migration failed:', lastDbError);
      // Never silently fall back to SQLite when DATABASE_URL is configured
      throw new Error(`Central PostgreSQL database unavailable: ${lastDbError}`);
    }
  }

  if (isProd && process.env.ALLOW_EMBEDDED_SQLITE !== 'true') {
    lastDbError = 'DATABASE_URL is not configured in production.';
    throw new Error('DATABASE_URL is required in production. Refusing to fall back to an empty embedded SQLite database.');
  }

  await initializeSqlite();
  await runMigrations({ dialect: 'sqlite', query });
  await seedSqliteDemoIfEmpty();
  lastDbError = null;
}

export async function closeDatabase() {
  if (pool) {
    await pool.end();
    pool = null;
  }
  if (sqlite) {
    saveSqliteDisk();
  }
  isConnectedPostgres = false;
}

function convertRows(rows) {
  return rows.map(row => {
    for (const [key, value] of Object.entries(row)) {
      if (
        value !== null &&
        (['c', 'count', 'total', 'version_number', 'max_version'].includes(key) ||
          key.endsWith('_count') ||
          key.endsWith('_rows'))
      ) {
        row[key] = Number(value);
      }
    }
    return row;
  });
}

function convertSql(sql) {
  let paramIdx = 0;
  return sql
    .replace(/datetime\('now',\s*'-'\s*\|\|\s*\?\s*\|\|\s*' days'\)/gi, "CURRENT_TIMESTAMP - (?::int * INTERVAL '1 day')")
    .replace(/datetime\('now',\s*'-'\s*\|\|\s*\?\s*\|\|\s*' minutes'\)/gi, "CURRENT_TIMESTAMP - (?::int * INTERVAL '1 minute')")
    .replace(/strftime\('%Y-%m',\s*([^)]+)\)/gi, "TO_CHAR($1::timestamp, 'YYYY-MM')")
    .replace(/strftime\('%Y-%m',\s*'now'\)/gi, "TO_CHAR(CURRENT_TIMESTAMP, 'YYYY-MM')")
    .replace(/date\('now',\s*'-(\d+) days'\)/gi, "CURRENT_DATE - INTERVAL '$1 days'")
    .replace(/date\('now'\)/gi, 'CURRENT_DATE')
    .replace(/date\(((?:[a-z_]+\.)?created_at)\)/gi, '$1::date')
    .replace(/datetime\('now'\)/gi, 'CURRENT_TIMESTAMP')
    .replace(/\bLIKE\b/gi, 'ILIKE')
    .replace(/\?/g, () => `$${++paramIdx}`);
}

export function preparePostgresSql(sql) {
  return convertSql(sql);
}

function normalizeArgs(args) {
  return args.map(value => (value === undefined ? null : value));
}

function appendReturningIfInsert(sql) {
  const insertTable = /^\s*INSERT\s+INTO\s+([a-z_]+)/i.exec(sql)?.[1]?.toLowerCase();
  if (!insertTable || TABLES_WITHOUT_ID_PK.has(insertTable)) return { sql, primaryKey: null };
  if (/\bRETURNING\b/i.test(sql)) return { sql, primaryKey: 'id' };
  return {
    sql: `${sql.trim().replace(/;$/, '')} RETURNING id`,
    primaryKey: 'id',
  };
}

export const query = {
  async get(sql, ...args) {
    if (!isConnectedPostgres) {
      const stmt = sqlite.prepare(sql);
      stmt.bind(normalizeArgs(args));
      let row = undefined;
      if (stmt.step()) {
        row = stmt.getAsObject();
      }
      stmt.free();
      return row;
    }
    const result = await pool.query(preparePostgresSql(sql), normalizeArgs(args));
    return convertRows(result.rows)[0];
  },

  async all(sql, ...args) {
    if (!isConnectedPostgres) {
      const stmt = sqlite.prepare(sql);
      stmt.bind(normalizeArgs(args));
      const rows = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject());
      }
      stmt.free();
      return rows;
    }
    const result = await pool.query(preparePostgresSql(sql), normalizeArgs(args));
    return convertRows(result.rows);
  },

  async run(sql, ...args) {
    if (!isConnectedPostgres) {
      sqlite.run(sql, normalizeArgs(args));
      const changes = sqlite.getRowsModified();
      const lastRes = sqlite.exec('SELECT last_insert_rowid() as id');
      const lastId = lastRes[0]?.values[0]?.[0] ? Number(lastRes[0].values[0][0]) : null;
      saveSqliteDisk();
      return { changes, lastInsertRowid: lastId };
    }
    const { sql: returningSql, primaryKey } = appendReturningIfInsert(sql);
    const result = await pool.query(preparePostgresSql(returningSql), normalizeArgs(args));
    return {
      changes: result.rowCount,
      lastInsertRowid: primaryKey ? (result.rows[0]?.[primaryKey] ?? null) : null,
    };
  },

  async exec(sql) {
    if (!isConnectedPostgres) {
      const res = sqlite.exec(sql);
      saveSqliteDisk();
      return res;
    }
    return pool.query(sql);
  },

  async transaction(callback) {
    if (!isConnectedPostgres) {
      const runTx = async () => {
        inTransaction = true;
        sqlite.run('BEGIN TRANSACTION;');
        const txQuery = {
          get: (sql, ...args) => query.get(sql, ...args),
          all: (sql, ...args) => query.all(sql, ...args),
          run: (sql, ...args) => query.run(sql, ...args),
          exec: (sql) => query.exec(sql),
        };
        try {
          const result = await callback(txQuery);
          sqlite.run('COMMIT;');
          inTransaction = false;
          saveSqliteDisk();
          return result;
        } catch (error) {
          try { sqlite.run('ROLLBACK;'); } catch {}
          inTransaction = false;
          throw error;
        }
      };

      const prev = sqliteTxQueue;
      let release;
      sqliteTxQueue = new Promise(resolve => { release = resolve; });
      await prev;
      try {
        return await runTx();
      } finally {
        release();
      }
    }

    const client = await pool.connect();
    const transactionQuery = {
      async run(sql, ...args) {
        const { sql: returningSql, primaryKey } = appendReturningIfInsert(sql);
        const result = await client.query(preparePostgresSql(returningSql), normalizeArgs(args));
        return {
          changes: result.rowCount,
          lastInsertRowid: primaryKey ? (result.rows[0]?.[primaryKey] ?? null) : null,
        };
      },
      async get(sql, ...args) {
        const result = await client.query(preparePostgresSql(sql), normalizeArgs(args));
        return convertRows(result.rows)[0];
      },
      async all(sql, ...args) {
        const result = await client.query(preparePostgresSql(sql), normalizeArgs(args));
        return convertRows(result.rows);
      },
      async exec(sql) {
        return client.query(sql);
      },
    };

    try {
      await client.query('BEGIN');
      const result = await callback(transactionQuery);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },
};

export async function getCurrentDataVersion(executor = query) {
  const row = await executor.get('SELECT COALESCE(MAX(version_number), 1) as max_version FROM data_versions');
  return Number(row?.max_version || 1);
}

export async function bumpDataVersion(executor = query, { summary = 'Data update', recordsAffected = 1, source = 'PORTAL_EDIT', actorUserId = null } = {}) {
  const res = await executor.run(
    `INSERT INTO data_versions (version_number, change_summary, records_affected, source, actor_user_id)
     VALUES (NULL, ?, ?, ?, ?)`,
    summary,
    recordsAffected,
    source,
    actorUserId
  );
  const newVersion = Number(res.lastInsertRowid);
  await executor.run('UPDATE data_versions SET version_number = ? WHERE id = ?', newVersion, newVersion);
  return newVersion;
}
