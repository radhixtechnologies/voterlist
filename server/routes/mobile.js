import express from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { query, bumpDataVersion, getCurrentDataVersion, getDatabaseHealth } from '../db.js';
import { authenticateToken, requireRole, JWT_SECRET } from '../middleware/auth.js';
import { recordAuditLog } from '../middleware/logger.js';
import { getPortalSetting } from '../utils/settings.js';
import {
  sanitizeText,
  normalizeMobile,
  isRestrictedHeader,
  parseInteger,
} from '../utils/validation.js';
import { buildVoterScopeClause, buildVoterSearchFilters, canAccessVoter } from '../utils/scoping.js';

const router = express.Router();

const mobileAuthLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many mobile authentication requests. Try again in 1 minute.' },
});

const mobileApiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 180,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Mobile API rate limit exceeded. Please slow down.' },
});

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function toMobileVoterProjection(v) {
  if (!v) return null;
  return {
    id: v.id,
    epic_number: v.epic_number,
    EPIC_NO: v.epic_number,
    full_name: v.full_name,
    FULL_NAME_V1: v.full_name,
    first_name: v.first_name,
    FM_NAME_V1: v.first_name || v.full_name,
    surname: v.surname,
    LASTNAME_V1: v.surname,
    full_name_rom: v.full_name_rom,
    first_name_rom: v.first_name_rom,
    FM_NAME_ROM: v.first_name_rom,
    surname_rom: v.surname_rom,
    LASTNAME_ROM: v.surname_rom,
    relative_full_name: v.relative_full_name,
    RLN_FULL_NM_V1: v.relative_full_name,
    relation_type: v.relation_type,
    RLN_TYPE: v.relation_type,
    mobile: v.mobile,
    MOBILE_NO: v.mobile,
    age: v.age,
    AGE: v.age,
    gender: v.gender,
    GENDER: v.gender,
    house_number: v.house_number,
    C_HOUSE_NO: v.house_number,
    address: v.address,
    village: v.village,
    VILLAGE_V1: v.village,
    section_name: v.section_name,
    SECTION_NAME_V1: v.section_name,
    polling_station_name: v.polling_station_name,
    PSBUILDING_NAME_V1: v.polling_station_name,
    part_number: v.part_number,
    PART_NO: v.part_number,
    serial_number: v.serial_number,
    SLNOINPART: v.serial_number,
    constituency: v.constituency,
    district: v.district,
    DISTRICT_V1: v.district,
    state: v.state,
    qualification: v.qualification,
    occupation: v.occupation,
    is_deceased: Boolean(v.is_deceased),
    civic_issue_note: v.civic_issue_note || null,
    civic_department: v.civic_department || null,
    status: v.status,
    data_version: v.data_version,
    updated_at: v.updated_at,
  };
}

// GET /api/mobile/health
router.get('/health', async (req, res) => {
  const [dbHealth, serverDataVersion, minAppVersion, syncBatchLimit] = await Promise.all([
    getDatabaseHealth(),
    getCurrentDataVersion().catch(() => 0),
    getPortalSetting('android_min_app_version', '2.0.0').catch(() => '2.0.0'),
    getPortalSetting('sync_batch_limit', '500').catch(() => '500'),
  ]);

  const statusCode = dbHealth.connected ? 200 : 503;
  res.status(statusCode).json({
    status: dbHealth.connected ? 'online' : 'degraded',
    service: 'CivicPulse Mobile Sync API',
    database: dbHealth,
    serverDataVersion,
    minAppVersion,
    syncBatchLimit: Number(syncBatchLimit) || 500,
    timestamp: new Date().toISOString(),
  });
});

// POST /api/mobile/auth/login
router.post('/auth/login', mobileAuthLimiter, async (req, res) => {
  const identifier = sanitizeText(req.body.identifier || req.body.username, 120);
  const password = req.body.password;
  const deviceId = sanitizeText(req.body.deviceId || req.body.device_id, 120);
  const deviceName = sanitizeText(req.body.deviceName || req.body.device_name, 120) || 'Android Device';
  const appVersion = sanitizeText(req.body.appVersion || req.body.app_version, 40) || '2.0.0';

  if (!identifier || !password) {
    return res.status(400).json({ message: 'Login identifier and password are required.' });
  }
  if (!deviceId) {
    return res.status(400).json({ message: 'Device ID (deviceId) is required for mobile device authentication.' });
  }

  const user = await query.get(
    `SELECT * FROM users WHERE LOWER(login_id) = LOWER(?) OR LOWER(email) = LOWER(?) OR mobile = ?`,
    identifier,
    identifier,
    identifier
  );

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    await recordAuditLog({
      req,
      userId: user?.id || null,
      userName: user?.name || identifier,
      userRole: user?.role || 'UNKNOWN',
      action: 'MOBILE_LOGIN',
      targetType: 'DEVICE_SESSION',
      targetId: deviceId,
      result: 'FAILURE',
      details: { device_id: deviceId, reason: 'Invalid credentials' },
    });
    return res.status(401).json({ message: 'Invalid credentials.' });
  }

  if (user.status !== 'ACTIVE') {
    return res.status(403).json({ message: `Account is ${user.status.toLowerCase()}.` });
  }

  if (!['SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'].includes(user.role)) {
    await recordAuditLog({
      req,
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      action: 'MOBILE_LOGIN',
      targetType: 'DEVICE_SESSION',
      targetId: deviceId,
      result: 'DENIED',
      details: { reason: 'Role not permitted on administrative Android client' },
    });
    return res.status(403).json({ message: 'Only authorized administrative staff can access the mobile sync application.' });
  }

  const sessionUuid = crypto.randomUUID();
  const refreshToken = crypto.randomBytes(40).toString('hex');
  const refreshHash = hashToken(refreshToken);
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  await query.run(
    `UPDATE device_sessions SET status = 'REVOKED', updated_at = datetime('now')
     WHERE user_id = ? AND device_id = ? AND status = 'ACTIVE'`,
    user.id,
    deviceId
  );

  await query.run(
    `INSERT INTO device_sessions (session_uuid, user_id, device_id, device_name, app_version, platform, refresh_token_hash, expires_at)
     VALUES (?, ?, ?, ?, ?, 'ANDROID', ?, ?)`,
    sessionUuid,
    user.id,
    deviceId,
    deviceName,
    appVersion,
    refreshHash,
    expiresAt
  );

  await query.run("UPDATE users SET last_login_at = datetime('now') WHERE id = ?", user.id);

  const token = jwt.sign(
    {
      id: user.id,
      login_id: user.login_id,
      role: user.role,
      name: user.name,
      session_uuid: sessionUuid,
      device_id: deviceId,
    },
    JWT_SECRET,
    { expiresIn: '2h' }
  );

  const [serverDataVersion, minAppVersion] = await Promise.all([
    getCurrentDataVersion(),
    getPortalSetting('android_min_app_version', '2.0.0'),
  ]);

  await recordAuditLog({
    req,
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action: 'MOBILE_LOGIN',
    targetType: 'DEVICE_SESSION',
    targetId: sessionUuid,
    details: { device_id: deviceId, device_name: deviceName, app_version: appVersion },
  });

  res.json({
    token,
    refreshToken,
    expiresIn: 7200,
    sessionUuid,
    serverDataVersion,
    minAppVersion,
    user: {
      id: user.id,
      login_id: user.login_id,
      name: user.name,
      role: user.role,
      assigned_district_id: user.assigned_district_id,
      assigned_constituency_id: user.assigned_constituency_id,
    },
  });
});

// POST /api/mobile/auth/refresh
router.post('/auth/refresh', mobileAuthLimiter, async (req, res) => {
  const { refreshToken, deviceId } = req.body || {};
  if (!refreshToken || !deviceId) {
    return res.status(400).json({ message: 'refreshToken and deviceId are required.' });
  }

  const refreshHash = hashToken(String(refreshToken));
  const session = await query.get(
    `SELECT ds.*, u.login_id, u.name, u.role, u.status as user_status
     FROM device_sessions ds
     JOIN users u ON ds.user_id = u.id
     WHERE ds.refresh_token_hash = ? AND ds.device_id = ?`,
    refreshHash,
    String(deviceId)
  );

  if (!session || session.status !== 'ACTIVE' || session.user_status !== 'ACTIVE') {
    return res.status(401).json({ message: 'Refresh token is invalid or session has been revoked.' });
  }

  if (new Date(session.expires_at).getTime() < Date.now()) {
    await query.run("UPDATE device_sessions SET status = 'REVOKED', updated_at = datetime('now') WHERE id = ?", session.id);
    return res.status(401).json({ message: 'Refresh token has expired. Please sign in again.' });
  }

  const newRefreshToken = crypto.randomBytes(40).toString('hex');
  const newRefreshHash = hashToken(newRefreshToken);
  const newExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  await query.run(
    `UPDATE device_sessions
     SET refresh_token_hash = ?, expires_at = ?, updated_at = datetime('now')
     WHERE id = ?`,
    newRefreshHash,
    newExpiresAt,
    session.id
  );

  const token = jwt.sign(
    {
      id: session.user_id,
      login_id: session.login_id,
      role: session.role,
      name: session.name,
      session_uuid: session.session_uuid,
      device_id: session.device_id,
    },
    JWT_SECRET,
    { expiresIn: '2h' }
  );

  res.json({
    token,
    refreshToken: newRefreshToken,
    expiresIn: 7200,
    serverDataVersion: await getCurrentDataVersion(),
  });
});

// POST /api/mobile/auth/logout
router.post('/auth/logout', authenticateToken, async (req, res) => {
  const deviceId = sanitizeText(req.body?.deviceId, 120);
  if (req.deviceSession) {
    await query.run("UPDATE device_sessions SET status = 'REVOKED', updated_at = datetime('now') WHERE id = ?", req.deviceSession.id);
  } else if (deviceId) {
    await query.run(
      "UPDATE device_sessions SET status = 'REVOKED', updated_at = datetime('now') WHERE user_id = ? AND device_id = ?",
      req.user.id,
      deviceId
    );
  }

  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'MOBILE_LOGOUT',
    targetType: 'DEVICE_SESSION',
    targetId: deviceId || req.user.id,
  });

  res.json({ message: 'Mobile session terminated successfully.' });
});

// Apply mobile rate limiter and staff role check for all voter/sync endpoints
router.use(mobileApiLimiter);

// GET /api/mobile/voters/search
router.get('/voters/search', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 25));
  const offset = (page - 1) * limit;

  const queryParams = { ...req.query, search: req.query.q || req.query.search || '' };
  const scope = buildVoterScopeClause(req.user, { alias: 'v' });
  const filters = buildVoterSearchFilters(queryParams, { alias: 'v' });

  const conditions = [...scope.conditions, ...filters.conditions];
  const params = [...scope.params, ...filters.params];
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const total = (await query.get(`SELECT COUNT(*) as c FROM voters v ${whereClause}`, ...params)).c;
  const rows = await query.all(
    `SELECT v.* FROM voters v ${whereClause}
     ORDER BY COALESCE(v.part_number, 999999) ASC, COALESCE(v.serial_number, 999999) ASC, v.id ASC
     LIMIT ? OFFSET ?`,
    ...params,
    limit,
    offset
  );

  res.json({
    voters: rows.map(toMobileVoterProjection),
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
});

// GET /api/mobile/voters/:id (Supports numeric voter ID or EPIC number)
router.get('/voters/:id', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const param = String(req.params.id).trim();
  const isNumeric = /^\d+$/.test(param);

  const voter = isNumeric
    ? await query.get('SELECT * FROM voters WHERE id = ?', Number(param))
    : await query.get('SELECT * FROM voters WHERE UPPER(epic_number) = UPPER(?)', param);

  if (!voter) {
    return res.status(404).json({ message: 'Voter record not found.' });
  }

  const allowed = await canAccessVoter(req.user, voter);
  if (!allowed) {
    return res.status(403).json({ message: 'Access denied for this voter record.' });
  }

  res.json({ voter: toMobileVoterProjection(voter) });
});

// GET /api/mobile/districts
router.get('/districts', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const scope = buildVoterScopeClause(req.user, { alias: 'v' });
  const where = scope.conditions.length ? `WHERE ${scope.conditions.join(' AND ')}` : '';
  const districts = await query.all(
    `SELECT d.id, d.name, d.name_rom, d.code, d.state, COUNT(v.id) as voter_count
     FROM districts d
     JOIN voters v ON v.district_id = d.id
     ${where}
     GROUP BY d.id, d.name, d.name_rom, d.code, d.state
     ORDER BY d.name ASC`,
    ...scope.params
  );
  res.json({ districts });
});

// GET /api/mobile/parts
router.get('/parts', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit) || 100));
  const offset = (page - 1) * limit;

  const scope = buildVoterScopeClause(req.user, { alias: 'v' });
  const conditions = ['v.part_number IS NOT NULL', ...scope.conditions];
  const params = [...scope.params];

  if (req.query.district) {
    conditions.push('v.district LIKE ?');
    params.push(`%${req.query.district.trim()}%`);
  }
  if (req.query.search) {
    const q = `%${req.query.search.trim()}%`;
    conditions.push('(CAST(v.part_number AS TEXT) LIKE ? OR v.polling_station_name LIKE ?)');
    params.push(q, q);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;
  const parts = await query.all(
    `SELECT v.part_number,
            MAX(v.polling_station_name) as polling_station_name,
            MAX(v.district) as district,
            MAX(v.constituency) as constituency,
            COUNT(*) as voter_count
     FROM voters v
     ${where}
     GROUP BY v.part_number
     ORDER BY v.part_number ASC
     LIMIT ? OFFSET ?`,
    ...params,
    limit,
    offset
  );

  res.json({ parts, page, limit });
});

// GET /api/mobile/parts/:partNumber/voters
router.get('/parts/:partNumber/voters', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const partNumber = parseInteger(req.params.partNumber);
  if (partNumber === null) {
    return res.status(400).json({ message: 'Valid numeric partNumber is required.' });
  }

  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit) || 50));
  const offset = (page - 1) * limit;

  const scope = buildVoterScopeClause(req.user, { alias: 'v' });
  const conditions = ['v.part_number = ?', ...scope.conditions];
  const params = [partNumber, ...scope.params];

  if (req.query.district) {
    conditions.push('v.district LIKE ?');
    params.push(`%${req.query.district.trim()}%`);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;
  const total = (await query.get(`SELECT COUNT(*) as c FROM voters v ${where}`, ...params)).c;
  const rows = await query.all(
    `SELECT v.* FROM voters v ${where}
     ORDER BY COALESCE(v.serial_number, 999999) ASC, v.id ASC
     LIMIT ? OFFSET ?`,
    ...params,
    limit,
    offset
  );

  res.json({
    partNumber,
    voters: rows.map(toMobileVoterProjection),
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    },
  });
});

// GET /api/mobile/sync/version
router.get('/sync/version', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const scope = buildVoterScopeClause(req.user, { alias: 'v' });
  const where = scope.conditions.length ? `WHERE ${scope.conditions.join(' AND ')}` : '';
  const sinceVersion = parseInteger(req.query.sinceVersion) || 0;

  const [serverDataVersion, totalRow, pendingRow] = await Promise.all([
    getCurrentDataVersion(),
    query.get(`SELECT COUNT(*) as c FROM voters v ${where}`, ...scope.params),
    query.get(
      `SELECT COUNT(*) as c FROM voters v ${where ? `${where} AND` : 'WHERE'} v.data_version > ?`,
      ...scope.params,
      sinceVersion
    ),
  ]);

  res.json({
    serverDataVersion,
    totalAuthorizedRecords: totalRow?.c || 0,
    pendingChanges: pendingRow?.c || 0,
    lastDeviceSyncVersion: req.deviceSession?.last_sync_version ?? null,
  });
});

// GET /api/mobile/sync/changes (Incremental paginated pull sync)
router.get('/sync/changes', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const started = Date.now();
  const sinceVersion = Math.max(0, parseInteger(req.query.sinceVersion) || 0);
  const maxBatch = Number(await getPortalSetting('sync_batch_limit', '500')) || 500;
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(maxBatch, Math.max(1, parseInt(req.query.limit) || 200));
  const offset = (page - 1) * limit;
  const deviceId = sanitizeText(req.query.deviceId, 120) || req.deviceSession?.device_id || 'unknown-device';

  const scope = buildVoterScopeClause(req.user, { alias: 'v' });
  const conditions = ['v.data_version > ?', ...scope.conditions];
  const params = [sinceVersion, ...scope.params];
  const where = `WHERE ${conditions.join(' AND ')}`;

  const [serverDataVersion, totalRow, rows] = await Promise.all([
    getCurrentDataVersion(),
    query.get(`SELECT COUNT(*) as c FROM voters v ${where}`, ...params),
    query.all(
      `SELECT v.* FROM voters v ${where}
       ORDER BY v.data_version ASC, v.id ASC
       LIMIT ? OFFSET ?`,
      ...params,
      limit,
      offset
    ),
  ]);

  const totalPending = totalRow?.c || 0;
  const highestBatchVersion = rows.length > 0 ? Math.max(...rows.map(r => Number(r.data_version || 0))) : sinceVersion;
  const hasMore = offset + rows.length < totalPending;
  const syncUuid = crypto.randomUUID();
  const durationMs = Date.now() - started;

  await query.run(
    `INSERT INTO sync_logs (sync_uuid, user_id, device_session_id, device_id, direction, from_version, to_version, records_sent, status, duration_ms, completed_at)
     VALUES (?, ?, ?, ?, 'PULL', ?, ?, ?, 'SUCCESS', ?, datetime('now'))`,
    syncUuid,
    req.user.id,
    req.deviceSession?.id || null,
    deviceId,
    sinceVersion,
    highestBatchVersion,
    rows.length,
    durationMs
  );

  res.json({
    syncUuid,
    serverDataVersion,
    sinceVersion,
    highestBatchVersion,
    hasMore,
    records: rows.map(toMobileVoterProjection),
    pagination: {
      total: totalPending,
      page,
      limit,
      totalPages: Math.ceil(totalPending / limit) || 1,
    },
  });
});

// POST /api/mobile/sync/status (Acknowledge sync batch & record status)
router.post('/sync/status', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const {
    deviceId,
    syncedVersion = 0,
    recordsApplied = 0,
    failedRecords = 0,
    status = 'SUCCESS',
    errorMessage = null,
  } = req.body || {};

  const cleanDeviceId = sanitizeText(deviceId, 120) || req.deviceSession?.device_id || 'unknown-device';
  const cleanStatus = ['SUCCESS', 'PARTIAL', 'FAILED'].includes(String(status).toUpperCase())
    ? String(status).toUpperCase()
    : 'SUCCESS';

  const syncUuid = crypto.randomUUID();
  await query.run(
    `INSERT INTO sync_logs (sync_uuid, user_id, device_session_id, device_id, direction, to_version, records_applied, failed_records, status, error_message, completed_at)
     VALUES (?, ?, ?, ?, 'ACK', ?, ?, ?, ?, ?, datetime('now'))`,
    syncUuid,
    req.user.id,
    req.deviceSession?.id || null,
    cleanDeviceId,
    parseInteger(syncedVersion) || 0,
    parseInteger(recordsApplied) || 0,
    parseInteger(failedRecords) || 0,
    cleanStatus,
    sanitizeText(errorMessage, 500)
  );

  if (cleanStatus === 'SUCCESS' || cleanStatus === 'PARTIAL') {
    await query.run(
      `UPDATE device_sessions
       SET last_sync_version = CASE WHEN ? > last_sync_version THEN ? ELSE last_sync_version END,
           last_sync_at = datetime('now'),
           updated_at = datetime('now')
       WHERE user_id = ? AND device_id = ? AND status = 'ACTIVE'`,
      parseInteger(syncedVersion) || 0,
      parseInteger(syncedVersion) || 0,
      req.user.id,
      cleanDeviceId
    );
  }

  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'MOBILE_SYNC_STATUS',
    targetType: 'SYNC_LOG',
    targetId: syncUuid,
    result: cleanStatus === 'FAILED' ? 'FAILURE' : 'SUCCESS',
    details: { device_id: cleanDeviceId, synced_version: syncedVersion, records_applied: recordsApplied, status: cleanStatus },
  });

  res.json({ message: 'Sync status recorded.', syncUuid, status: cleanStatus });
});

// POST /api/mobile/sync/corrections (Permitted offline administrative corrections with conflict detection)
router.post('/sync/corrections', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const { deviceId, corrections = [] } = req.body || {};
  if (!Array.isArray(corrections) || corrections.length === 0) {
    return res.status(400).json({ message: 'A non-empty corrections array is required.' });
  }
  if (corrections.length > 200) {
    return res.status(400).json({ message: 'Maximum 200 corrections per sync batch.' });
  }

  const cleanDeviceId = sanitizeText(deviceId, 120) || req.deviceSession?.device_id || 'unknown-device';
  const syncUuid = crypto.randomUUID();
  const started = Date.now();

  const logRes = await query.run(
    `INSERT INTO sync_logs (sync_uuid, user_id, device_session_id, device_id, direction, status)
     VALUES (?, ?, ?, ?, 'PUSH_CORRECTION', 'STARTED')`,
    syncUuid,
    req.user.id,
    req.deviceSession?.id || null,
    cleanDeviceId
  );
  const syncLogId = logRes.lastInsertRowid;

  const applied = [];
  const conflicts = [];
  const rejected = [];

  for (const item of corrections) {
    const epic = sanitizeText(item.epic_number || item.EPIC_NO, 40);
    const voterId = parseInteger(item.voter_id || item.id);
    const clientVersion = parseInteger(item.client_version) || 0;
    const updates = item.updates || {};

    // Check restricted fields (never permit offline vote status, religion, caste, or support targeting)
    const restrictedFound = Object.keys(updates).filter(k => isRestrictedHeader(k));
    if (restrictedFound.length > 0) {
      rejected.push({
        epic_number: epic,
        voter_id: voterId,
        reason: `Restricted fields blocked (${restrictedFound.join(', ')}). Offline voting-status and demographic profiling edits are prohibited.`,
      });
      continue;
    }

    const voter = voterId
      ? await query.get('SELECT * FROM voters WHERE id = ?', voterId)
      : epic
        ? await query.get('SELECT * FROM voters WHERE UPPER(epic_number) = UPPER(?)', epic)
        : null;

    if (!voter) {
      rejected.push({ epic_number: epic, voter_id: voterId, reason: 'Voter record not found in central database.' });
      continue;
    }

    const canEdit = await canAccessVoter(req.user, voter);
    if (!canEdit) {
      rejected.push({ epic_number: voter.epic_number, voter_id: voter.id, reason: 'Unauthorized for this voter.' });
      continue;
    }

    const permittedUpdates = {};
    if (updates.mobile !== undefined || updates.updatedMobile !== undefined) {
      const rawMob = updates.mobile ?? updates.updatedMobile;
      if (rawMob !== null && String(rawMob).trim() !== '') {
        const cleanMob = normalizeMobile(rawMob);
        if (!cleanMob) {
          rejected.push({ epic_number: voter.epic_number, voter_id: voter.id, reason: 'Invalid 10-digit mobile format.' });
          continue;
        }
        permittedUpdates.mobile = cleanMob;
      }
    }
    if (updates.address !== undefined) {
      const cleanAddr = sanitizeText(updates.address, 400);
      if (cleanAddr) permittedUpdates.address = cleanAddr;
    }
    if (updates.house_number !== undefined || updates.C_HOUSE_NO !== undefined) {
      const cleanHouse = sanitizeText(updates.house_number ?? updates.C_HOUSE_NO, 60);
      if (cleanHouse) permittedUpdates.house_number = cleanHouse;
    }
    if (updates.village !== undefined || updates.VILLAGE_V1 !== undefined) {
      const cleanVill = sanitizeText(updates.village ?? updates.VILLAGE_V1, 120);
      if (cleanVill) permittedUpdates.village = cleanVill;
    }
    if (updates.civic_issue_note !== undefined || updates.problem !== undefined) {
      permittedUpdates.civic_issue_note = sanitizeText(updates.civic_issue_note ?? updates.problem, 300);
    }
    if (updates.civic_department !== undefined || updates.department !== undefined) {
      permittedUpdates.civic_department = sanitizeText(updates.civic_department ?? updates.department, 100);
    }
    if (updates.is_deceased !== undefined || updates.isDead !== undefined) {
      const deadFlag = updates.is_deceased ?? updates.isDead;
      if (deadFlag === 1 || deadFlag === true || deadFlag === '1') {
        permittedUpdates.is_deceased = 1;
        permittedUpdates.status = 'DECEASED';
      }
    }

    if (Object.keys(permittedUpdates).length === 0) {
      rejected.push({ epic_number: voter.epic_number, voter_id: voter.id, reason: 'No permitted administrative fields supplied.' });
      continue;
    }

    // Conflict detection: central database is authoritative if server data_version > clientVersion
    if (clientVersion > 0 && voter.data_version > clientVersion) {
      let hasConflict = false;
      for (const [field, clientVal] of Object.entries(permittedUpdates)) {
        const serverVal = voter[field];
        if (serverVal !== null && serverVal !== undefined && String(serverVal) !== String(clientVal)) {
          hasConflict = true;
          await query.run(
            `INSERT INTO sync_conflicts (sync_log_id, voter_id, epic_number, field_name, client_value, server_value, client_version, server_version, resolution_status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
            syncLogId,
            voter.id,
            voter.epic_number,
            field,
            String(clientVal),
            String(serverVal),
            clientVersion,
            voter.data_version
          );
        }
      }
      if (hasConflict) {
        conflicts.push({
          voter_id: voter.id,
          epic_number: voter.epic_number,
          client_version: clientVersion,
          server_version: voter.data_version,
          resolution: 'PENDING_REVIEW_SERVER_AUTHORITATIVE',
        });
        continue;
      }
    }

    await query.transaction(async tx => {
      const newVer = await bumpDataVersion(tx, {
        summary: `Mobile correction on ${voter.epic_number || voter.id}`,
        recordsAffected: 1,
        source: 'MOBILE_SYNC',
        actorUserId: req.user.id,
      });

      await tx.run(
        `UPDATE voters SET
           mobile = COALESCE(?, mobile),
           address = COALESCE(?, address),
           house_number = COALESCE(?, house_number),
           village = COALESCE(?, village),
           civic_issue_note = COALESCE(?, civic_issue_note),
           civic_department = COALESCE(?, civic_department),
           is_deceased = COALESCE(?, is_deceased),
           status = COALESCE(?, status),
           data_version = ?,
           last_modified_by = ?,
           updated_at = datetime('now')
         WHERE id = ?`,
        permittedUpdates.mobile ?? null,
        permittedUpdates.address ?? null,
        permittedUpdates.house_number ?? null,
        permittedUpdates.village ?? null,
        permittedUpdates.civic_issue_note ?? null,
        permittedUpdates.civic_department ?? null,
        permittedUpdates.is_deceased ?? null,
        permittedUpdates.status ?? null,
        newVer,
        req.user.id,
        voter.id
      );

      applied.push({ voter_id: voter.id, epic_number: voter.epic_number, new_version: newVer });
    });
  }

  const finalStatus =
    rejected.length > 0 || conflicts.length > 0
      ? (applied.length > 0 ? 'PARTIAL' : 'FAILED')
      : 'SUCCESS';

  await query.run(
    `UPDATE sync_logs
     SET records_applied = ?, conflicts_detected = ?, failed_records = ?,
         status = ?, duration_ms = ?, completed_at = datetime('now')
     WHERE id = ?`,
    applied.length,
    conflicts.length,
    rejected.length,
    finalStatus,
    Date.now() - started,
    syncLogId
  );

  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'MOBILE_SYNC_CORRECTIONS',
    targetType: 'SYNC_LOG',
    targetId: syncUuid,
    result: finalStatus === 'FAILED' ? 'FAILURE' : 'SUCCESS',
    details: { applied: applied.length, conflicts: conflicts.length, rejected: rejected.length },
  });

  res.json({
    syncUuid,
    status: finalStatus,
    serverDataVersion: await getCurrentDataVersion(),
    applied,
    conflicts,
    rejected,
  });
});

// GET /api/mobile/sync/history
router.get('/sync/history', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 25));
  const isSuper = req.user.role === 'SUPER_ADMIN';
  const logs = isSuper
    ? await query.all(
        `SELECT sl.*, u.name as user_name, u.login_id
         FROM sync_logs sl LEFT JOIN users u ON sl.user_id = u.id
         ORDER BY sl.created_at DESC LIMIT ?`,
        limit
      )
    : await query.all(
        `SELECT sl.*, u.name as user_name, u.login_id
         FROM sync_logs sl LEFT JOIN users u ON sl.user_id = u.id
         WHERE sl.user_id = ?
         ORDER BY sl.created_at DESC LIMIT ?`,
        req.user.id,
        limit
      );
  res.json({ syncLogs: logs });
});

// POST /api/mobile/sync/retry
router.post('/sync/retry', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const syncUuid = sanitizeText(req.body?.syncUuid, 80);
  if (!syncUuid) return res.status(400).json({ message: 'syncUuid is required.' });

  const existing = await query.get('SELECT * FROM sync_logs WHERE sync_uuid = ?', syncUuid);
  if (!existing) return res.status(404).json({ message: 'Sync log not found.' });
  if (req.user.role !== 'SUPER_ADMIN' && existing.user_id !== req.user.id) {
    return res.status(403).json({ message: 'Access denied.' });
  }

  await query.run("UPDATE sync_logs SET status = 'RETRYING' WHERE id = ?", existing.id);
  res.json({
    message: 'Sync retry initialized. Resume pull from last confirmed version.',
    fromVersion: existing.from_version || 0,
    serverDataVersion: await getCurrentDataVersion(),
  });
});

// ======================== WEB ADMIN MONITORING ENDPOINTS ========================

// GET /api/mobile/admin/overview (Super Admin)
router.get('/admin/overview', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const [serverDataVersion, sessions, syncLogs, conflicts] = await Promise.all([
    getCurrentDataVersion(),
    query.all(`
      SELECT ds.id, ds.session_uuid, ds.user_id, ds.device_id, ds.device_name, ds.app_version,
             ds.platform, ds.last_sync_version, ds.last_sync_at, ds.status, ds.created_at,
             u.name as user_name, u.login_id, u.role
      FROM device_sessions ds
      JOIN users u ON ds.user_id = u.id
      ORDER BY ds.updated_at DESC
      LIMIT 50
    `),
    query.all(`
      SELECT sl.*, u.name as user_name, u.login_id, u.role
      FROM sync_logs sl
      LEFT JOIN users u ON sl.user_id = u.id
      ORDER BY sl.created_at DESC
      LIMIT 50
    `),
    query.all(`
      SELECT sc.*, v.full_name as voter_name
      FROM sync_conflicts sc
      LEFT JOIN voters v ON sc.voter_id = v.id
      ORDER BY sc.created_at DESC
      LIMIT 50
    `),
  ]);

  res.json({
    serverDataVersion,
    sessions,
    syncLogs,
    conflicts,
  });
});

// POST /api/mobile/admin/conflicts/:id/resolve (Super Admin)
router.post('/admin/conflicts/:id/resolve', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const conflictId = Number(req.params.id);
  const { resolution } = req.body || {};
  if (!['SERVER_WINS', 'CLIENT_APPLIED', 'DISMISSED'].includes(resolution)) {
    return res.status(400).json({ message: 'Invalid conflict resolution.' });
  }

  const conflict = await query.get('SELECT * FROM sync_conflicts WHERE id = ?', conflictId);
  if (!conflict) return res.status(404).json({ message: 'Conflict not found.' });

  const allowedFields = new Set(['mobile', 'address', 'house_number', 'village', 'civic_issue_note', 'civic_department']);
  await query.transaction(async tx => {
    if (resolution === 'CLIENT_APPLIED' && allowedFields.has(conflict.field_name)) {
      const newVer = await bumpDataVersion(tx, {
        summary: `Conflict #${conflictId} resolved (client value applied)`,
        recordsAffected: 1,
        source: 'PORTAL_EDIT',
        actorUserId: req.user.id,
      });
      await tx.run(
        `UPDATE voters SET ${conflict.field_name} = ?, data_version = ?, last_modified_by = ?, updated_at = datetime('now') WHERE id = ?`,
        conflict.client_value,
        newVer,
        req.user.id,
        conflict.voter_id
      );
    }
    await tx.run(
      "UPDATE sync_conflicts SET resolution_status = ?, resolved_by = ?, resolved_at = datetime('now') WHERE id = ?",
      resolution,
      req.user.id,
      conflictId
    );
  });

  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'RESOLVE_SYNC_CONFLICT',
    targetType: 'SYNC_CONFLICT',
    targetId: conflictId,
    details: { resolution, epic_number: conflict.epic_number, field: conflict.field_name },
  });

  res.json({ message: `Conflict resolved as ${resolution}.` });
});

// POST /api/mobile/admin/sessions/:id/revoke (Super Admin)
router.post('/admin/sessions/:id/revoke', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const sessionId = Number(req.params.id);
  await query.run("UPDATE device_sessions SET status = 'REVOKED', updated_at = datetime('now') WHERE id = ?", sessionId);
  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'REVOKE_DEVICE_SESSION',
    targetType: 'DEVICE_SESSION',
    targetId: sessionId,
  });
  res.json({ message: 'Device session revoked.' });
});

export default router;
