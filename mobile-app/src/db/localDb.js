import * as SQLite from 'expo-sqlite';

const DB_NAME = 'civicpulse_voters.db';
let dbPromise = null;

const PERMITTED_CORRECTION_FIELDS = new Set([
  'mobile',
  'address',
  'house_number',
  'village',
  'is_deceased',
  'civic_issue_note',
  'civic_department',
]);

export async function getDb() {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await initializeSchema(db);
      return db;
    })();
  }
  return dbPromise;
}

export async function initializeSchema(db) {
  await db.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS voters (
      id INTEGER PRIMARY KEY,
      epic_number TEXT,
      full_name TEXT NOT NULL,
      first_name TEXT,
      surname TEXT,
      full_name_rom TEXT,
      first_name_rom TEXT,
      surname_rom TEXT,
      relative_full_name TEXT,
      relation_type TEXT,
      mobile TEXT,
      age INTEGER,
      gender TEXT,
      house_number TEXT,
      address TEXT,
      village TEXT,
      section_name TEXT,
      polling_station_name TEXT,
      part_number INTEGER,
      serial_number INTEGER,
      constituency TEXT,
      district TEXT,
      state TEXT,
      qualification TEXT,
      occupation TEXT,
      is_deceased INTEGER DEFAULT 0,
      civic_issue_note TEXT,
      civic_department TEXT,
      status TEXT DEFAULT 'ACTIVE',
      data_version INTEGER DEFAULT 1,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sync_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pending_corrections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      server_voter_id INTEGER,
      epic_number TEXT,
      client_version INTEGER DEFAULT 0,
      updates_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING',
      error_message TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sync_history_local (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sync_uuid TEXT,
      direction TEXT NOT NULL,
      from_version INTEGER DEFAULT 0,
      to_version INTEGER DEFAULT 0,
      records_count INTEGER DEFAULT 0,
      status TEXT NOT NULL,
      message TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_local_voters_epic ON voters(epic_number);
    CREATE INDEX IF NOT EXISTS idx_local_voters_part_serial ON voters(part_number, serial_number);
    CREATE INDEX IF NOT EXISTS idx_local_voters_surname ON voters(surname);
    CREATE INDEX IF NOT EXISTS idx_local_voters_name ON voters(full_name);
    CREATE INDEX IF NOT EXISTS idx_local_voters_village ON voters(village);
    CREATE INDEX IF NOT EXISTS idx_local_voters_district ON voters(district);
    CREATE INDEX IF NOT EXISTS idx_local_voters_version ON voters(data_version);
  `);
}

export async function getSyncMeta(key, fallback = null) {
  const db = await getDb();
  const row = await db.getFirstAsync('SELECT value FROM sync_meta WHERE key = ?', [key]);
  return row ? row.value : fallback;
}

export async function setSyncMeta(key, value) {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO sync_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, String(value ?? '')]
  );
}

export async function upsertSyncedVoters(records = []) {
  if (!Array.isArray(records) || records.length === 0) return { upserted: 0, maxVersion: 0 };
  const db = await getDb();
  let maxVersion = 0;

  await db.withTransactionAsync(async () => {
    for (const r of records) {
      const ver = Number(r.data_version || 1);
      if (ver > maxVersion) maxVersion = ver;
      await db.runAsync(
        `INSERT INTO voters (
          id, epic_number, full_name, first_name, surname,
          full_name_rom, first_name_rom, surname_rom,
          relative_full_name, relation_type, mobile, age, gender,
          house_number, address, village, section_name, polling_station_name,
          part_number, serial_number, constituency, district, state,
          qualification, occupation, is_deceased, civic_issue_note, civic_department, status, data_version, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          epic_number = excluded.epic_number,
          full_name = excluded.full_name,
          first_name = excluded.first_name,
          surname = excluded.surname,
          full_name_rom = excluded.full_name_rom,
          first_name_rom = excluded.first_name_rom,
          surname_rom = excluded.surname_rom,
          relative_full_name = excluded.relative_full_name,
          relation_type = excluded.relation_type,
          mobile = excluded.mobile,
          age = excluded.age,
          gender = excluded.gender,
          house_number = excluded.house_number,
          address = excluded.address,
          village = excluded.village,
          section_name = excluded.section_name,
          polling_station_name = excluded.polling_station_name,
          part_number = excluded.part_number,
          serial_number = excluded.serial_number,
          constituency = excluded.constituency,
          district = excluded.district,
          state = excluded.state,
          qualification = excluded.qualification,
          occupation = excluded.occupation,
          is_deceased = excluded.is_deceased,
          civic_issue_note = excluded.civic_issue_note,
          civic_department = excluded.civic_department,
          status = excluded.status,
          data_version = excluded.data_version,
          updated_at = excluded.updated_at`,
        [
          r.id,
          r.epic_number || null,
          r.full_name || 'Unknown',
          r.first_name || null,
          r.surname || null,
          r.full_name_rom || null,
          r.first_name_rom || null,
          r.surname_rom || null,
          r.relative_full_name || null,
          r.relation_type || null,
          r.mobile || null,
          r.age ?? null,
          r.gender || null,
          r.house_number || null,
          r.address || null,
          r.village || null,
          r.section_name || null,
          r.polling_station_name || null,
          r.part_number ?? null,
          r.serial_number ?? null,
          r.constituency || null,
          r.district || null,
          r.state || null,
          r.qualification || null,
          r.occupation || null,
          r.is_deceased ? 1 : 0,
          r.civic_issue_note || null,
          r.civic_department || null,
          r.status || 'ACTIVE',
          ver,
          r.updated_at || null,
        ]
      );
    }
  });

  return { upserted: records.length, maxVersion };
}

export async function searchLocalVoters({
  search = '',
  partNumber = '',
  district = '',
  surname = '',
  village = '',
  houseNumber = '',
  minAge = '',
  maxAge = '',
  onlyWithMobile = false,
  limit = 40,
  offset = 0,
} = {}) {
  const db = await getDb();
  const conditions = [];
  const params = [];

  const q = String(search || '').trim();
  if (q) {
    const like = `%${q}%`;
    const numQ = /^\d+$/.test(q) ? Number(q) : null;
    const parts = [
      'full_name LIKE ?',
      'full_name_rom LIKE ?',
      'surname LIKE ?',
      'surname_rom LIKE ?',
      'epic_number LIKE ?',
      'mobile LIKE ?',
      'village LIKE ?',
      'polling_station_name LIKE ?',
      'house_number LIKE ?',
    ];
    params.push(like, like, like, like, like, like, like, like, like);
    if (numQ !== null) {
      parts.push('part_number = ?');
      parts.push('serial_number = ?');
      params.push(numQ, numQ);
    }
    conditions.push(`(${parts.join(' OR ')})`);
  }

  if (partNumber !== '' && partNumber !== null && partNumber !== undefined) {
    conditions.push('part_number = ?');
    params.push(Number(partNumber));
  }
  if (district) {
    conditions.push('district LIKE ?');
    params.push(`%${district}%`);
  }
  if (surname) {
    conditions.push('(surname LIKE ? OR surname_rom LIKE ?)');
    params.push(`%${surname}%`, `%${surname}%`);
  }
  if (village) {
    conditions.push('village LIKE ?');
    params.push(`%${village}%`);
  }
  if (houseNumber) {
    conditions.push('house_number LIKE ?');
    params.push(`%${houseNumber}%`);
  }
  if (minAge !== '' && minAge !== null && minAge !== undefined && !Number.isNaN(Number(minAge))) {
    conditions.push('age >= ?');
    params.push(Number(minAge));
  }
  if (maxAge !== '' && maxAge !== null && maxAge !== undefined && !Number.isNaN(Number(maxAge))) {
    conditions.push('age <= ?');
    params.push(Number(maxAge));
  }
  if (onlyWithMobile) {
    conditions.push("mobile IS NOT NULL AND TRIM(mobile) != ''");
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const countRow = await db.getFirstAsync(`SELECT COUNT(*) as total FROM voters ${where}`, params);
  const rows = await db.getAllAsync(
    `SELECT * FROM voters ${where}
     ORDER BY COALESCE(part_number, 999999) ASC, COALESCE(serial_number, 999999) ASC, full_name ASC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return {
    voters: rows,
    total: Number(countRow?.total || 0),
  };
}

export async function getLocalVoterById(id) {
  const db = await getDb();
  return db.getFirstAsync('SELECT * FROM voters WHERE id = ?', [Number(id)]);
}

export async function getLocalParts({ search = '' } = {}) {
  const db = await getDb();
  const conditions = ['part_number IS NOT NULL'];
  const params = [];
  if (search.trim()) {
    const q = `%${search.trim()}%`;
    conditions.push('(CAST(part_number AS TEXT) LIKE ? OR polling_station_name LIKE ? OR district LIKE ?)');
    params.push(q, q, q);
  }
  const where = `WHERE ${conditions.join(' AND ')}`;
  return db.getAllAsync(
    `SELECT part_number,
            MAX(polling_station_name) as polling_station_name,
            MAX(district) as district,
            MAX(constituency) as constituency,
            COUNT(*) as voter_count
     FROM voters
     ${where}
     GROUP BY part_number
     ORDER BY part_number ASC`,
    params
  );
}

export async function getLocalStats() {
  const db = await getDb();
  const [totalRow, partsRow, distRow, pendingRow, localVer, serverVer, lastSyncAt, lastStatus] = await Promise.all([
    db.getFirstAsync('SELECT COUNT(*) as c FROM voters'),
    db.getFirstAsync('SELECT COUNT(DISTINCT part_number) as c FROM voters WHERE part_number IS NOT NULL'),
    db.getFirstAsync("SELECT COUNT(DISTINCT district) as c FROM voters WHERE district IS NOT NULL AND district != ''"),
    db.getFirstAsync("SELECT COUNT(*) as c FROM pending_corrections WHERE status IN ('PENDING', 'FAILED')"),
    getSyncMeta('local_data_version', '0'),
    getSyncMeta('server_data_version', '0'),
    getSyncMeta('last_sync_at', ''),
    getSyncMeta('last_sync_status', 'NEVER'),
  ]);

  return {
    totalVoters: Number(totalRow?.c || 0),
    totalParts: Number(partsRow?.c || 0),
    totalDistricts: Number(distRow?.c || 0),
    pendingCorrections: Number(pendingRow?.c || 0),
    localVersion: Number(localVer || 0),
    serverVersion: Number(serverVer || 0),
    lastSyncAt: lastSyncAt || null,
    lastSyncStatus: lastStatus || 'NEVER',
  };
}

export async function getLocalBoothAgeAndSurnameSummary() {
  const db = await getDb();
  const [ageGroups, topSurnames] = await Promise.all([
    db.getAllAsync(`
      SELECT part_number,
             MAX(polling_station_name) as booth_name,
             SUM(CASE WHEN age BETWEEN 18 AND 25 THEN 1 ELSE 0 END) as g18_25,
             SUM(CASE WHEN age BETWEEN 26 AND 35 THEN 1 ELSE 0 END) as g26_35,
             SUM(CASE WHEN age BETWEEN 36 AND 45 THEN 1 ELSE 0 END) as g36_45,
             SUM(CASE WHEN age BETWEEN 46 AND 60 THEN 1 ELSE 0 END) as g46_60,
             SUM(CASE WHEN age >= 61 THEN 1 ELSE 0 END) as g61_plus,
             COUNT(*) as total
      FROM voters
      WHERE part_number IS NOT NULL
      GROUP BY part_number
      ORDER BY part_number ASC
      LIMIT 60
    `),
    db.getAllAsync(`
      SELECT surname, COUNT(*) as count
      FROM voters
      WHERE surname IS NOT NULL AND TRIM(surname) != ''
      GROUP BY surname
      ORDER BY count DESC
      LIMIT 25
    `),
  ]);

  return { ageGroups, topSurnames };
}

export async function getLocalSurnames({ partNumber = null, search = '' } = {}) {
  const db = await getDb();
  const conditions = ["surname IS NOT NULL AND TRIM(surname) != ''"];
  const params = [];
  if (partNumber !== null && partNumber !== undefined && partNumber !== '') {
    conditions.push('part_number = ?');
    params.push(Number(partNumber));
  }
  if (search.trim()) {
    const q = `%${search.trim()}%`;
    conditions.push('(surname LIKE ? OR surname_rom LIKE ?)');
    params.push(q, q);
  }
  const where = `WHERE ${conditions.join(' AND ')}`;
  return db.getAllAsync(
    `SELECT TRIM(surname) as surname, MAX(surname_rom) as surname_rom, COUNT(*) as count
     FROM voters
     ${where}
     GROUP BY TRIM(surname)
     ORDER BY count DESC, surname ASC
     LIMIT 200`,
    params
  );
}

export async function getLocalVillages({ search = '' } = {}) {
  const db = await getDb();
  const conditions = ["village IS NOT NULL AND TRIM(village) != ''"];
  const params = [];
  if (search.trim()) {
    const q = `%${search.trim()}%`;
    conditions.push('(village LIKE ? OR district LIKE ?)');
    params.push(q, q);
  }
  const where = `WHERE ${conditions.join(' AND ')}`;
  return db.getAllAsync(
    `SELECT TRIM(village) as village, MAX(district) as district, COUNT(*) as voter_count
     FROM voters
     ${where}
     GROUP BY TRIM(village)
     ORDER BY voter_count DESC, village ASC
     LIMIT 200`,
    params
  );
}

export async function getLocalAgeBracketsSummary() {
  const db = await getDb();
  return db.getFirstAsync(`
    SELECT
      SUM(CASE WHEN age BETWEEN 18 AND 25 THEN 1 ELSE 0 END) as g18_25,
      SUM(CASE WHEN age BETWEEN 26 AND 35 THEN 1 ELSE 0 END) as g26_35,
      SUM(CASE WHEN age BETWEEN 36 AND 45 THEN 1 ELSE 0 END) as g36_45,
      SUM(CASE WHEN age BETWEEN 46 AND 60 THEN 1 ELSE 0 END) as g46_60,
      SUM(CASE WHEN age >= 61 THEN 1 ELSE 0 END) as g61_plus,
      COUNT(*) as total
    FROM voters
  `);
}

export async function queueOfflineCorrection({ voter, updates }) {
  if (!voter || !voter.id) throw new Error('Voter record is required.');
  const safeUpdates = {};
  for (const [k, v] of Object.entries(updates || {})) {
    if (PERMITTED_CORRECTION_FIELDS.has(k)) {
      safeUpdates[k] = v;
    }
  }
  if (Object.keys(safeUpdates).length === 0) {
    throw new Error('No permitted administrative fields provided.');
  }

  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO pending_corrections (server_voter_id, epic_number, client_version, updates_json, status)
       VALUES (?, ?, ?, ?, 'PENDING')`,
      [voter.id, voter.epic_number || null, Number(voter.data_version || 0), JSON.stringify(safeUpdates)]
    );

    // Reflect permitted correction immediately in local DB for offline continuity
    await db.runAsync(
      `UPDATE voters SET
         mobile = COALESCE(?, mobile),
         address = COALESCE(?, address),
         house_number = COALESCE(?, house_number),
         village = COALESCE(?, village),
         is_deceased = COALESCE(?, is_deceased),
         status = CASE WHEN ? = 1 THEN 'DECEASED' ELSE status END,
         civic_issue_note = COALESCE(?, civic_issue_note),
         civic_department = COALESCE(?, civic_department)
       WHERE id = ?`,
      [
        safeUpdates.mobile ?? null,
        safeUpdates.address ?? null,
        safeUpdates.house_number ?? null,
        safeUpdates.village ?? null,
        safeUpdates.is_deceased !== undefined ? (safeUpdates.is_deceased ? 1 : 0) : null,
        safeUpdates.is_deceased ? 1 : 0,
        safeUpdates.civic_issue_note ?? null,
        safeUpdates.civic_department ?? null,
        voter.id,
      ]
    );
  });
}

export async function getPendingCorrections() {
  const db = await getDb();
  return db.getAllAsync("SELECT * FROM pending_corrections WHERE status IN ('PENDING', 'FAILED') ORDER BY id ASC");
}

export async function updateCorrectionStatus(id, status, errorMessage = null) {
  const db = await getDb();
  await db.runAsync('UPDATE pending_corrections SET status = ?, error_message = ? WHERE id = ?', [
    status,
    errorMessage,
    id,
  ]);
}

export async function recordLocalSyncHistory({ syncUuid, direction, fromVersion = 0, toVersion = 0, recordsCount = 0, status, message = '' }) {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO sync_history_local (sync_uuid, direction, from_version, to_version, records_count, status, message)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [syncUuid || null, direction, fromVersion, toVersion, recordsCount, status, message]
  );
}

export async function getLocalSyncHistory(limit = 30) {
  const db = await getDb();
  return db.getAllAsync('SELECT * FROM sync_history_local ORDER BY id DESC LIMIT ?', [limit]);
}

export async function clearLocalDatabase() {
  const db = await getDb();
  await db.execAsync(`
    DELETE FROM pending_corrections;
    DELETE FROM sync_history_local;
    DELETE FROM sync_meta;
    DELETE FROM voters;
  `);
}
