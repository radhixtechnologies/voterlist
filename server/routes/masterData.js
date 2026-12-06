import express from 'express';
import { query } from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { recordAuditLog } from '../middleware/logger.js';
import { sanitizeText, parseInteger } from '../utils/validation.js';

const router = express.Router();

// GET /api/master-data/options (Authenticated staff: dynamic dropdown options populated from DB)
router.get('/options', authenticateToken, async (req, res) => {
  const [districts, constituencies, pollingStations, parts, wards, importJobs] = await Promise.all([
    query.all(`
      SELECT d.id, d.name, d.name_rom, d.code, d.state,
             COUNT(v.id) as voter_count
      FROM districts d
      LEFT JOIN voters v ON v.district_id = d.id
      GROUP BY d.id, d.name, d.name_rom, d.code, d.state
      ORDER BY d.name ASC
    `),
    query.all(`
      SELECT c.id, c.district_id, c.name, c.code, c.constituency_type,
             d.name as district_name,
             COUNT(v.id) as voter_count
      FROM constituencies c
      LEFT JOIN districts d ON c.district_id = d.id
      LEFT JOIN voters v ON v.constituency_id = c.id
      GROUP BY c.id, c.district_id, c.name, c.code, c.constituency_type, d.name
      ORDER BY c.name ASC
    `),
    query.all(`
      SELECT ps.id, ps.district_id, ps.constituency_id, ps.part_number, ps.name, ps.name_rom, ps.address, ps.code,
             d.name as district_name, c.name as constituency_name,
             COUNT(v.id) as voter_count
      FROM polling_stations ps
      LEFT JOIN districts d ON ps.district_id = d.id
      LEFT JOIN constituencies c ON ps.constituency_id = c.id
      LEFT JOIN voters v ON v.polling_station_id = ps.id
      GROUP BY ps.id, ps.district_id, ps.constituency_id, ps.part_number, ps.name, ps.name_rom, ps.address, ps.code, d.name, c.name
      ORDER BY ps.part_number ASC, ps.name ASC
      LIMIT 500
    `),
    query.all(`
      SELECT pp.id, pp.district_id, pp.constituency_id, pp.polling_station_id, pp.part_number, pp.part_name,
             d.name as district_name, ps.name as polling_station_name,
             COUNT(v.id) as voter_count
      FROM polling_parts pp
      LEFT JOIN districts d ON pp.district_id = d.id
      LEFT JOIN polling_stations ps ON pp.polling_station_id = ps.id
      LEFT JOIN voters v ON v.polling_part_id = pp.id
      GROUP BY pp.id, pp.district_id, pp.constituency_id, pp.polling_station_id, pp.part_number, pp.part_name, d.name, ps.name
      ORDER BY pp.part_number ASC
      LIMIT 500
    `),
    query.all(`
      SELECT DISTINCT ward
      FROM voters
      WHERE ward IS NOT NULL AND TRIM(ward) != ''
      ORDER BY ward ASC
      LIMIT 200
    `),
    req.user.role === 'SUPER_ADMIN'
      ? query.all(`
          SELECT id, job_uuid, original_filename, status, inserted_rows, updated_rows, created_at
          FROM import_jobs
          WHERE status IN ('COMPLETED', 'COMPLETED_WITH_ERRORS')
          ORDER BY created_at DESC
          LIMIT 50
        `)
      : Promise.resolve([]),
  ]);

  res.json({
    districts,
    constituencies,
    pollingStations,
    parts,
    wards: wards.map(w => w.ward),
    importJobs,
  });
});

// ======================== DISTRICTS ========================

router.get('/districts', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const districts = await query.all(`
    SELECT d.*,
           (SELECT COUNT(*) FROM constituencies c WHERE c.district_id = d.id) as constituencies_count,
           (SELECT COUNT(*) FROM polling_stations ps WHERE ps.district_id = d.id) as polling_stations_count,
           (SELECT COUNT(*) FROM voters v WHERE v.district_id = d.id) as voters_count
    FROM districts d
    ORDER BY d.name ASC
  `);
  res.json({ districts });
});

router.post('/districts', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const name = sanitizeText(req.body.name, 120);
  const name_rom = sanitizeText(req.body.name_rom, 120) || (name ? name.toLowerCase() : null);
  const code = sanitizeText(req.body.code, 30)?.toUpperCase() || null;
  const state = sanitizeText(req.body.state, 80) || 'Bihar';

  if (!name) {
    return res.status(400).json({ message: 'District name is required.' });
  }

  const existing = await query.get(
    'SELECT id FROM districts WHERE LOWER(name) = LOWER(?) OR (code IS NOT NULL AND LOWER(code) = LOWER(?))',
    name,
    code || ''
  );
  if (existing) {
    return res.status(409).json({ message: 'A district with this name or code already exists.' });
  }

  const result = await query.run(
    'INSERT INTO districts (name, name_rom, code, state) VALUES (?, ?, ?, ?)',
    name,
    name_rom,
    code,
    state
  );

  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'CREATE_DISTRICT',
    targetType: 'DISTRICT',
    targetId: result.lastInsertRowid,
    details: { name, code, state },
  });

  const district = await query.get('SELECT * FROM districts WHERE id = ?', result.lastInsertRowid);
  res.status(201).json({ message: 'District created successfully.', district });
});

router.patch('/districts/:id', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await query.get('SELECT * FROM districts WHERE id = ?', id);
  if (!existing) return res.status(404).json({ message: 'District not found.' });

  const name = sanitizeText(req.body.name, 120) || existing.name;
  const name_rom = sanitizeText(req.body.name_rom, 120) ?? existing.name_rom;
  const code = req.body.code !== undefined ? (sanitizeText(req.body.code, 30)?.toUpperCase() || null) : existing.code;
  const state = sanitizeText(req.body.state, 80) || existing.state;

  await query.run(
    "UPDATE districts SET name = ?, name_rom = ?, code = ?, state = ?, updated_at = datetime('now') WHERE id = ?",
    name,
    name_rom,
    code,
    state,
    id
  );
  await query.run('UPDATE voters SET district = ?, state = ? WHERE district_id = ?', name, state, id);

  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'UPDATE_DISTRICT',
    targetType: 'DISTRICT',
    targetId: id,
    details: { name, code, state },
  });

  res.json({ message: 'District updated successfully.' });
});

router.delete('/districts/:id', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const id = Number(req.params.id);
  const linkedVoters = (await query.get('SELECT COUNT(*) as c FROM voters WHERE district_id = ?', id)).c;
  if (linkedVoters > 0) {
    return res.status(409).json({
      message: `Cannot delete district with ${linkedVoters} associated voter records. Reassign or remove linked voters first.`,
    });
  }
  await query.run('DELETE FROM districts WHERE id = ?', id);
  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'DELETE_DISTRICT',
    targetType: 'DISTRICT',
    targetId: id,
  });
  res.json({ message: 'District deleted successfully.' });
});

// ======================== CONSTITUENCIES ========================

router.get('/constituencies', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const { districtId } = req.query;
  const conditions = [];
  const params = [];
  if (districtId) {
    conditions.push('c.district_id = ?');
    params.push(Number(districtId));
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const constituencies = await query.all(
    `SELECT c.*, d.name as district_name, d.state,
            (SELECT COUNT(*) FROM polling_stations ps WHERE ps.constituency_id = c.id) as polling_stations_count,
            (SELECT COUNT(*) FROM voters v WHERE v.constituency_id = c.id) as voters_count
     FROM constituencies c
     LEFT JOIN districts d ON c.district_id = d.id
     ${where}
     ORDER BY d.name ASC, c.name ASC`,
    ...params
  );
  res.json({ constituencies });
});

router.post('/constituencies', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const district_id = parseInteger(req.body.district_id);
  const name = sanitizeText(req.body.name, 140);
  const code = sanitizeText(req.body.code, 30)?.toUpperCase() || null;
  const constituency_type = sanitizeText(req.body.constituency_type, 30)?.toUpperCase() || 'ASSEMBLY';

  if (!district_id || !name) {
    return res.status(400).json({ message: 'District and Constituency name are required.' });
  }

  const dist = await query.get('SELECT id FROM districts WHERE id = ?', district_id);
  if (!dist) return res.status(404).json({ message: 'Selected district not found.' });

  const dup = await query.get(
    'SELECT id FROM constituencies WHERE district_id = ? AND LOWER(name) = LOWER(?)',
    district_id,
    name
  );
  if (dup) return res.status(409).json({ message: 'Constituency already exists in this district.' });

  const result = await query.run(
    'INSERT INTO constituencies (district_id, name, code, constituency_type) VALUES (?, ?, ?, ?)',
    district_id,
    name,
    code,
    constituency_type
  );

  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'CREATE_CONSTITUENCY',
    targetType: 'CONSTITUENCY',
    targetId: result.lastInsertRowid,
    details: { district_id, name, code, constituency_type },
  });

  const constituency = await query.get('SELECT * FROM constituencies WHERE id = ?', result.lastInsertRowid);
  res.status(201).json({ message: 'Constituency created successfully.', constituency });
});

router.patch('/constituencies/:id', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await query.get('SELECT * FROM constituencies WHERE id = ?', id);
  if (!existing) return res.status(404).json({ message: 'Constituency not found.' });

  const name = sanitizeText(req.body.name, 140) || existing.name;
  const code = req.body.code !== undefined ? (sanitizeText(req.body.code, 30)?.toUpperCase() || null) : existing.code;
  const district_id = parseInteger(req.body.district_id) || existing.district_id;
  const constituency_type = sanitizeText(req.body.constituency_type, 30)?.toUpperCase() || existing.constituency_type;

  await query.run(
    "UPDATE constituencies SET district_id = ?, name = ?, code = ?, constituency_type = ?, updated_at = datetime('now') WHERE id = ?",
    district_id,
    name,
    code,
    constituency_type,
    id
  );
  await query.run('UPDATE voters SET constituency = ? WHERE constituency_id = ?', name, id);

  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'UPDATE_CONSTITUENCY',
    targetType: 'CONSTITUENCY',
    targetId: id,
    details: { district_id, name, code },
  });

  res.json({ message: 'Constituency updated successfully.' });
});

router.delete('/constituencies/:id', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const id = Number(req.params.id);
  const linkedVoters = (await query.get('SELECT COUNT(*) as c FROM voters WHERE constituency_id = ?', id)).c;
  if (linkedVoters > 0) {
    return res.status(409).json({
      message: `Cannot delete constituency with ${linkedVoters} associated voter records.`,
    });
  }
  await query.run('DELETE FROM constituencies WHERE id = ?', id);
  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'DELETE_CONSTITUENCY',
    targetType: 'CONSTITUENCY',
    targetId: id,
  });
  res.json({ message: 'Constituency deleted successfully.' });
});

// ======================== POLLING STATIONS ========================

router.get('/polling-stations', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const { districtId, constituencyId, search = '', page = 1, limit = 50 } = req.query;
  const conditions = [];
  const params = [];
  if (districtId) {
    conditions.push('ps.district_id = ?');
    params.push(Number(districtId));
  }
  if (constituencyId) {
    conditions.push('ps.constituency_id = ?');
    params.push(Number(constituencyId));
  }
  if (search.trim()) {
    const q = `%${search.trim()}%`;
    conditions.push('(ps.name LIKE ? OR ps.name_rom LIKE ? OR ps.address LIKE ? OR CAST(ps.part_number AS TEXT) LIKE ?)');
    params.push(q, q, q, q);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = (await query.get(`SELECT COUNT(*) as c FROM polling_stations ps ${where}`, ...params)).c;
  const pageNum = Math.max(1, parseInt(page) || 1);
  const limitNum = Math.min(200, Math.max(1, parseInt(limit) || 50));
  const offset = (pageNum - 1) * limitNum;

  const pollingStations = await query.all(
    `SELECT ps.*, d.name as district_name, c.name as constituency_name,
            (SELECT COUNT(*) FROM voters v WHERE v.polling_station_id = ps.id) as voters_count
     FROM polling_stations ps
     LEFT JOIN districts d ON ps.district_id = d.id
     LEFT JOIN constituencies c ON ps.constituency_id = c.id
     ${where}
     ORDER BY ps.part_number ASC, ps.name ASC
     LIMIT ? OFFSET ?`,
    ...params,
    limitNum,
    offset
  );

  res.json({
    pollingStations,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  });
});

router.post('/polling-stations', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const district_id = parseInteger(req.body.district_id);
  const constituency_id = parseInteger(req.body.constituency_id);
  const part_number = parseInteger(req.body.part_number);
  const name = sanitizeText(req.body.name, 200);
  const name_rom = sanitizeText(req.body.name_rom, 200) || (name ? name.toLowerCase() : null);
  const address = sanitizeText(req.body.address, 300) || '';
  const code = sanitizeText(req.body.code, 40)?.toUpperCase() || null;

  if (!district_id || !name) {
    return res.status(400).json({ message: 'District and Polling Station name are required.' });
  }

  const result = await query.run(
    `INSERT INTO polling_stations (district_id, constituency_id, part_number, name, name_rom, address, code)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    district_id,
    constituency_id,
    part_number,
    name,
    name_rom,
    address,
    code
  );

  if (part_number !== null) {
    await query.run(
      `INSERT INTO polling_parts (district_id, constituency_id, polling_station_id, part_number, part_name)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(district_id, part_number) DO UPDATE SET
         polling_station_id = COALESCE(excluded.polling_station_id, polling_parts.polling_station_id),
         constituency_id = COALESCE(excluded.constituency_id, polling_parts.constituency_id)`,
      district_id,
      constituency_id,
      result.lastInsertRowid,
      part_number,
      name
    );
  }

  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'CREATE_POLLING_STATION',
    targetType: 'POLLING_STATION',
    targetId: result.lastInsertRowid,
    details: { district_id, constituency_id, part_number, name },
  });

  const pollingStation = await query.get('SELECT * FROM polling_stations WHERE id = ?', result.lastInsertRowid);
  res.status(201).json({ message: 'Polling station created successfully.', pollingStation });
});

router.patch('/polling-stations/:id', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await query.get('SELECT * FROM polling_stations WHERE id = ?', id);
  if (!existing) return res.status(404).json({ message: 'Polling station not found.' });

  const name = sanitizeText(req.body.name, 200) || existing.name;
  const name_rom = sanitizeText(req.body.name_rom, 200) ?? existing.name_rom;
  const address = req.body.address !== undefined ? (sanitizeText(req.body.address, 300) || '') : existing.address;
  const part_number = req.body.part_number !== undefined ? parseInteger(req.body.part_number) : existing.part_number;
  const constituency_id = req.body.constituency_id !== undefined ? parseInteger(req.body.constituency_id) : existing.constituency_id;
  const code = req.body.code !== undefined ? (sanitizeText(req.body.code, 40)?.toUpperCase() || null) : existing.code;

  await query.run(
    `UPDATE polling_stations
     SET name = ?, name_rom = ?, address = ?, part_number = ?, constituency_id = ?, code = ?, updated_at = datetime('now')
     WHERE id = ?`,
    name,
    name_rom,
    address,
    part_number,
    constituency_id,
    code,
    id
  );
  await query.run('UPDATE voters SET polling_station_name = ?, polling_station_name_rom = ? WHERE polling_station_id = ?', name, name_rom, id);

  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'UPDATE_POLLING_STATION',
    targetType: 'POLLING_STATION',
    targetId: id,
    details: { name, part_number },
  });

  res.json({ message: 'Polling station updated successfully.' });
});

router.delete('/polling-stations/:id', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const id = Number(req.params.id);
  const linkedVoters = (await query.get('SELECT COUNT(*) as c FROM voters WHERE polling_station_id = ?', id)).c;
  if (linkedVoters > 0) {
    return res.status(409).json({
      message: `Cannot delete polling station with ${linkedVoters} associated voter records.`,
    });
  }
  await query.run('DELETE FROM polling_stations WHERE id = ?', id);
  res.json({ message: 'Polling station deleted successfully.' });
});

// ======================== PART NUMBERS ========================

router.get('/parts', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const { districtId, search = '', page = 1, limit = 50 } = req.query;
  const conditions = [];
  const params = [];
  if (districtId) {
    conditions.push('pp.district_id = ?');
    params.push(Number(districtId));
  }
  if (search.trim()) {
    const q = `%${search.trim()}%`;
    conditions.push('(pp.part_name LIKE ? OR CAST(pp.part_number AS TEXT) LIKE ? OR ps.name LIKE ?)');
    params.push(q, q, q);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const total = (await query.get(
    `SELECT COUNT(*) as c FROM polling_parts pp LEFT JOIN polling_stations ps ON pp.polling_station_id = ps.id ${where}`,
    ...params
  )).c;
  const pageNum = Math.max(1, parseInt(page) || 1);
  const limitNum = Math.min(200, Math.max(1, parseInt(limit) || 50));
  const offset = (pageNum - 1) * limitNum;

  const parts = await query.all(
    `SELECT pp.*, d.name as district_name, c.name as constituency_name, ps.name as polling_station_name,
            (SELECT COUNT(*) FROM voters v WHERE v.polling_part_id = pp.id OR (v.district_id = pp.district_id AND v.part_number = pp.part_number)) as voters_count
     FROM polling_parts pp
     LEFT JOIN districts d ON pp.district_id = d.id
     LEFT JOIN constituencies c ON pp.constituency_id = c.id
     LEFT JOIN polling_stations ps ON pp.polling_station_id = ps.id
     ${where}
     ORDER BY d.name ASC, pp.part_number ASC
     LIMIT ? OFFSET ?`,
    ...params,
    limitNum,
    offset
  );

  res.json({
    parts,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  });
});

router.post('/parts', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const district_id = parseInteger(req.body.district_id);
  const constituency_id = parseInteger(req.body.constituency_id);
  const polling_station_id = parseInteger(req.body.polling_station_id);
  const part_number = parseInteger(req.body.part_number);
  const part_name = sanitizeText(req.body.part_name, 160) || `Part ${part_number}`;

  if (!district_id || part_number === null || part_number < 0) {
    return res.status(400).json({ message: 'District and a valid Part Number are required.' });
  }

  const dup = await query.get(
    'SELECT id FROM polling_parts WHERE district_id = ? AND part_number = ?',
    district_id,
    part_number
  );
  if (dup) {
    return res.status(409).json({ message: `Part Number ${part_number} already exists in this district.` });
  }

  const result = await query.run(
    `INSERT INTO polling_parts (district_id, constituency_id, polling_station_id, part_number, part_name)
     VALUES (?, ?, ?, ?, ?)`,
    district_id,
    constituency_id,
    polling_station_id,
    part_number,
    part_name
  );

  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'CREATE_PART',
    targetType: 'POLLING_PART',
    targetId: result.lastInsertRowid,
    details: { district_id, part_number, part_name },
  });

  const part = await query.get('SELECT * FROM polling_parts WHERE id = ?', result.lastInsertRowid);
  res.status(201).json({ message: 'Part number created successfully.', part });
});

router.patch('/parts/:id', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await query.get('SELECT * FROM polling_parts WHERE id = ?', id);
  if (!existing) return res.status(404).json({ message: 'Part record not found.' });

  const part_number = req.body.part_number !== undefined ? parseInteger(req.body.part_number) : existing.part_number;
  const part_name = req.body.part_name !== undefined ? sanitizeText(req.body.part_name, 160) : existing.part_name;
  const polling_station_id = req.body.polling_station_id !== undefined ? parseInteger(req.body.polling_station_id) : existing.polling_station_id;
  const constituency_id = req.body.constituency_id !== undefined ? parseInteger(req.body.constituency_id) : existing.constituency_id;

  await query.run(
    `UPDATE polling_parts
     SET part_number = ?, part_name = ?, polling_station_id = ?, constituency_id = ?, updated_at = datetime('now')
     WHERE id = ?`,
    part_number,
    part_name,
    polling_station_id,
    constituency_id,
    id
  );

  res.json({ message: 'Part number updated successfully.' });
});

router.delete('/parts/:id', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const id = Number(req.params.id);
  const linkedVoters = (await query.get('SELECT COUNT(*) as c FROM voters WHERE polling_part_id = ?', id)).c;
  if (linkedVoters > 0) {
    return res.status(409).json({
      message: `Cannot delete part number with ${linkedVoters} associated voter records.`,
    });
  }
  await query.run('DELETE FROM polling_parts WHERE id = ?', id);
  res.json({ message: 'Part number deleted successfully.' });
});

export default router;
