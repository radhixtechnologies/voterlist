import express from 'express';
import bcrypt from 'bcryptjs';
import { query, bumpDataVersion } from '../db.js';
import { authenticateToken, requireRole } from '../middleware/auth.js';
import { recordAuditLog } from '../middleware/logger.js';
import { getPortalSetting } from '../utils/settings.js';
import {
  sanitizeText,
  normalizeMobile,
  normalizeEpic,
  normalizeGender,
  parseInteger,
  parseAge,
  buildSourceRecordKey,
  escapeCsvCell,
} from '../utils/validation.js';
import { buildVoterScopeClause, buildVoterSearchFilters, canAccessVoter } from '../utils/scoping.js';

const router = express.Router();

async function generateVoterLoginId() {
  const countRow = await query.get("SELECT COUNT(*) as count FROM users WHERE role = 'VOTER'");
  const nextNum = 10001 + (countRow ? countRow.count : 0) + Math.floor(Math.random() * 10);
  let candidate = `VOTER${nextNum}`;

  while (await query.get('SELECT id FROM users WHERE login_id = ?', candidate)) {
    const randomSuffix = Math.floor(10000 + Math.random() * 90000);
    candidate = `VOTER${randomSuffix}`;
  }
  return candidate;
}

function generateTempPassword() {
  const words = ['Vote', 'Civic', 'Pulse', 'India', 'Nation', 'Ballot'];
  const word = words[Math.floor(Math.random() * words.length)];
  const num = Math.floor(1000 + Math.random() * 9000);
  return `${word}#${num}`;
}

async function resolveMasterLinks(tx, { district, state, constituency, pollingStation, partNumber }) {
  let districtId = null;
  let constituencyId = null;
  let pollingStationId = null;
  let pollingPartId = null;

  if (district) {
    let dist = await tx.get('SELECT id FROM districts WHERE LOWER(name) = LOWER(?)', district);
    if (!dist) {
      const ins = await tx.run(
        'INSERT INTO districts (name, name_rom, state) VALUES (?, ?, ?)',
        district,
        district.toLowerCase(),
        state || 'Bihar'
      );
      districtId = ins.lastInsertRowid;
    } else {
      districtId = dist.id;
    }
  }

  if (constituency && districtId) {
    let constRow = await tx.get(
      'SELECT id FROM constituencies WHERE district_id = ? AND LOWER(name) = LOWER(?)',
      districtId,
      constituency
    );
    if (!constRow) {
      const ins = await tx.run(
        'INSERT INTO constituencies (district_id, name) VALUES (?, ?)',
        districtId,
        constituency
      );
      constituencyId = ins.lastInsertRowid;
    } else {
      constituencyId = constRow.id;
    }
  }

  if (pollingStation && districtId) {
    let ps = await tx.get(
      'SELECT id FROM polling_stations WHERE district_id = ? AND COALESCE(part_number, -1) = COALESCE(?, -1) AND LOWER(name) = LOWER(?)',
      districtId,
      partNumber,
      pollingStation
    );
    if (!ps) {
      const ins = await tx.run(
        'INSERT INTO polling_stations (district_id, constituency_id, part_number, name, name_rom) VALUES (?, ?, ?, ?, ?)',
        districtId,
        constituencyId,
        partNumber,
        pollingStation,
        pollingStation.toLowerCase()
      );
      pollingStationId = ins.lastInsertRowid;
    } else {
      pollingStationId = ps.id;
    }
  }

  if (partNumber !== null && districtId) {
    let pp = await tx.get(
      'SELECT id FROM polling_parts WHERE district_id = ? AND part_number = ?',
      districtId,
      partNumber
    );
    if (!pp) {
      const ins = await tx.run(
        'INSERT INTO polling_parts (district_id, constituency_id, polling_station_id, part_number, part_name) VALUES (?, ?, ?, ?, ?)',
        districtId,
        constituencyId,
        pollingStationId,
        partNumber,
        pollingStation || `Part ${partNumber}`
      );
      pollingPartId = ins.lastInsertRowid;
    } else {
      pollingPartId = pp.id;
    }
  }

  return { districtId, constituencyId, pollingStationId, pollingPartId };
}

// GET /api/voters (Scoped server-side search, filter, sort, pagination)
router.get('/', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const {
    associateId = '',
    page = 1,
    limit = 10,
    sortBy = 'created_at',
    sortOrder = 'DESC',
  } = req.query;

  const scope = buildVoterScopeClause(req.user, { alias: 'v', associateId });
  const filters = buildVoterSearchFilters(req.query, { alias: 'v' });

  const conditions = [...scope.conditions, ...filters.conditions];
  const params = [...scope.params, ...filters.params];
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const totalRow = await query.get(`SELECT COUNT(*) as total FROM voters v ${whereClause}`, ...params);
  const total = totalRow ? totalRow.total : 0;

  const allowedSortCols = new Set([
    'id',
    'full_name',
    'surname',
    'epic_number',
    'mobile',
    'ward',
    'area',
    'district',
    'constituency',
    'polling_station_name',
    'part_number',
    'serial_number',
    'village',
    'age',
    'status',
    'created_at',
    'updated_at',
  ]);
  const safeSortBy = allowedSortCols.has(sortBy) ? `v.${sortBy}` : 'v.created_at';
  const safeSortOrder = String(sortOrder).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const pageNum = Math.max(1, parseInt(page) || 1);
  const limitNum = Math.min(100, Math.max(1, parseInt(limit) || 10));
  const offset = (pageNum - 1) * limitNum;

  const dataSql = `
    SELECT
      v.*,
      u.name as associate_name,
      u.login_id as associate_login_id,
      u.email as associate_email,
      ij.original_filename as import_filename
    FROM voters v
    LEFT JOIN users u ON v.associate_member_id = u.id
    LEFT JOIN import_jobs ij ON v.import_job_id = ij.id
    ${whereClause}
    ORDER BY ${safeSortBy} ${safeSortOrder}, v.id DESC
    LIMIT ? OFFSET ?
  `;

  const voters = await query.all(dataSql, ...params, limitNum, offset);

  res.json({
    voters,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum) || 1,
    },
  });
});

// GET /api/voters/export/csv (Strict permission: SUPER_ADMIN and scoped ADMIN only)
router.get('/export/csv', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN'), async (req, res) => {
  const scope = buildVoterScopeClause(req.user, { alias: 'v', associateId: req.query.associateId || '' });
  const filters = buildVoterSearchFilters(req.query, { alias: 'v' });

  const conditions = [...scope.conditions, ...filters.conditions];
  const params = [...scope.params, ...filters.params];
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const maxExportRows = 25000;
  const dataSql = `
    SELECT
      v.id,
      v.voter_login_id as "Login ID",
      v.epic_number as "EPIC / Voter ID",
      v.full_name as "Full Name",
      v.surname as "Surname",
      v.relative_full_name as "Relative Name",
      v.relation_type as "Relation Type",
      v.mobile as "Mobile",
      v.gender as "Gender",
      v.age as "Age",
      v.dob as "DOB",
      v.house_number as "House No",
      v.address as "Address",
      v.village as "Village",
      v.section_name as "Section",
      v.polling_station_name as "Polling Station",
      v.part_number as "Part No",
      v.serial_number as "Serial No",
      v.ward as "Ward",
      v.area as "Area",
      v.constituency as "Constituency",
      v.district as "District",
      v.state as "State",
      v.status as "Status",
      v.source_type as "Source",
      u.name as "Referred By",
      v.created_at as "Registration Date",
      v.updated_at as "Last Updated"
    FROM voters v
    LEFT JOIN users u ON v.associate_member_id = u.id
    ${whereClause}
    ORDER BY v.part_number ASC, v.serial_number ASC, v.created_at DESC
    LIMIT ?
  `;

  const rows = await query.all(dataSql, ...params, maxExportRows);

  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'EXPORT_VOTERS',
    targetType: 'VOTER_DIRECTORY',
    targetId: 'CSV',
    details: { row_count: rows.length, filters: { district: req.query.district, partNumber: req.query.partNumber, status: req.query.status } },
  });

  if (rows.length === 0) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="voters.csv"');
    return res.send('No records found');
  }

  const headers = Object.keys(rows[0]);
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map(row => headers.map(h => escapeCsvCell(row[h])).join(',')),
  ];

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="voter_export_${new Date().toISOString().split('T')[0]}.csv"`);
  res.send('\uFEFF' + csvLines.join('\n'));
});

// POST /api/voters (Create Voter - Associate Member or Super Admin)
router.post('/', authenticateToken, requireRole('SUPER_ADMIN', 'ASSOCIATE_MEMBER'), async (req, res) => {
  const regStatus = await getPortalSetting('registration_status', 'OPEN');
  if (regStatus === 'CLOSED' && req.user.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ message: 'Voter registration is currently closed by administrator policy.' });
  }
  if (regStatus === 'MAINTENANCE' && req.user.role !== 'SUPER_ADMIN') {
    return res.status(403).json({ message: 'Portal is currently in maintenance read-only mode.' });
  }

  const {
    full_name,
    first_name,
    surname,
    relative_full_name,
    relation_type,
    mobile,
    epic_number,
    dob,
    age,
    gender,
    address,
    house_number,
    village,
    section_name,
    polling_station_name,
    part_number,
    serial_number,
    state,
    district,
    constituency,
    ward,
    area,
    emergency_contact,
    qualification,
    occupation,
  } = req.body;

  const cleanFullName = sanitizeText(full_name, 160);
  const cleanAddress = sanitizeText(address, 400);
  const cleanState = sanitizeText(state, 80);
  const cleanDistrict = sanitizeText(district, 120);
  const cleanConstituency = sanitizeText(constituency, 140);
  const cleanWard = sanitizeText(ward, 140) || '';
  const cleanArea = sanitizeText(area, 140) || sanitizeText(village, 140) || '';

  if (!cleanFullName || !mobile || !cleanAddress || !cleanState || !cleanDistrict || !cleanConstituency || (!cleanWard && !cleanArea)) {
    return res.status(400).json({
      message: 'Please fill in all mandatory fields: Name, Mobile, Address, State, District, Constituency, Ward/Area.',
    });
  }

  const cleanMobile = normalizeMobile(mobile);
  if (!cleanMobile) {
    return res.status(400).json({ message: 'Please provide a valid 10-digit mobile number.' });
  }

  let cleanEpic = null;
  if (epic_number && String(epic_number).trim()) {
    cleanEpic = normalizeEpic(epic_number);
    if (!cleanEpic) {
      return res.status(400).json({ message: 'Invalid EPIC / Voter ID format. Use 4-32 alphanumeric characters.' });
    }
  } else {
    cleanEpic = `EPIC${Math.floor(100000 + Math.random() * 900000)}`;
  }

  const parsedAge = parseAge(age);
  if (!parsedAge.valid) {
    return res.status(400).json({ message: 'Age must be a valid integer between 18 and 120.' });
  }
  const normalizedGender = normalizeGender(gender || 'MALE');
  const parsedPart = parseInteger(part_number);
  const parsedSerial = parseInteger(serial_number);

  const existingVoter = await query.get(
    'SELECT id FROM voters WHERE mobile = ? OR UPPER(epic_number) = UPPER(?)',
    cleanMobile,
    cleanEpic
  );
  const existingUser = await query.get('SELECT id FROM users WHERE mobile = ?', cleanMobile);

  if (existingVoter || existingUser) {
    return res.status(409).json({
      message: 'This voter is already registered. A voter with this Mobile Number or Voter ID / EPIC already exists in the portal.',
    });
  }

  const associateMemberId = req.user.id;
  const associateMemberName = req.user.name;
  const loginId = await generateVoterLoginId();
  const tempPassword = generateTempPassword();
  const passwordHash = bcrypt.hashSync(tempPassword, 10);

  try {
    let newUserId;
    let voterId;

    await query.transaction(async tx => {
      const userResult = await tx.run(
        `INSERT INTO users (login_id, mobile, password_hash, name, role, status, created_by, must_change_password)
         VALUES (?, ?, ?, ?, 'VOTER', 'ACTIVE', ?, 1)`,
        loginId,
        cleanMobile,
        passwordHash,
        cleanFullName,
        associateMemberId
      );
      newUserId = userResult.lastInsertRowid;

      let computedAge = parsedAge.value;
      if (dob && !computedAge) {
        const birthDate = new Date(dob);
        if (!Number.isNaN(birthDate.getTime())) {
          computedAge = Math.floor((Date.now() - birthDate.getTime()) / (1000 * 60 * 60 * 24 * 365.25));
        }
      }

      const nameParts = cleanFullName.split(/\s+/);
      const derivedFirstName = sanitizeText(first_name, 100) || (nameParts.length > 1 ? nameParts.slice(0, -1).join(' ') : cleanFullName);
      const derivedSurname = sanitizeText(surname, 80) || (nameParts.length > 1 ? nameParts[nameParts.length - 1] : null);
      const cleanStation = sanitizeText(polling_station_name, 200);

      const links = await resolveMasterLinks(tx, {
        district: cleanDistrict,
        state: cleanState,
        constituency: cleanConstituency,
        pollingStation: cleanStation,
        partNumber: parsedPart,
      });

      const newVersion = await bumpDataVersion(tx, {
        summary: `Voter registered: ${cleanEpic}`,
        recordsAffected: 1,
        source: 'PORTAL_EDIT',
        actorUserId: req.user.id,
      });

      const sourceRecordKey = buildSourceRecordKey({ epicNumber: cleanEpic });

      const voterResult = await tx.run(
        `INSERT INTO voters (
          user_id, voter_login_id, epic_number, source_record_key,
          full_name, first_name, surname, relative_full_name, relation_type,
          mobile, gender, dob, age, address, house_number, village, section_name,
          ward, area, polling_station_name, part_number, serial_number,
          constituency, district, state,
          district_id, constituency_id, polling_station_id, polling_part_id,
          qualification, occupation, associate_member_id, emergency_contact,
          source_type, data_version, last_modified_by, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PORTAL', ?, ?, 'ACTIVE')`,
        newUserId,
        loginId,
        cleanEpic,
        sourceRecordKey,
        cleanFullName,
        derivedFirstName,
        derivedSurname,
        sanitizeText(relative_full_name, 160),
        sanitizeText(relation_type, 20),
        cleanMobile,
        normalizedGender.value || 'MALE',
        dob || null,
        computedAge,
        cleanAddress,
        sanitizeText(house_number, 60),
        sanitizeText(village, 120),
        sanitizeText(section_name, 200),
        cleanWard,
        cleanArea,
        cleanStation,
        parsedPart,
        parsedSerial,
        cleanConstituency,
        cleanDistrict,
        cleanState,
        links.districtId,
        links.constituencyId,
        links.pollingStationId,
        links.pollingPartId,
        sanitizeText(qualification, 100),
        sanitizeText(occupation, 100),
        associateMemberId,
        sanitizeText(emergency_contact, 120),
        newVersion,
        req.user.id
      );

      voterId = voterResult.lastInsertRowid;
    });

    await recordAuditLog({
      req,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      action: 'CREATE_VOTER',
      targetType: 'VOTER',
      targetId: voterId,
      details: {
        voter_id: voterId,
        login_id: loginId,
        epic_number: cleanEpic,
        registered_by: req.user.name,
      },
    });

    return res.status(201).json({
      message: 'Voter registered successfully!',
      voter: {
        id: voterId,
        user_id: newUserId,
        login_id: loginId,
        epic_number: cleanEpic,
        full_name: cleanFullName,
        mobile: cleanMobile,
        ward: cleanWard,
        area: cleanArea,
        constituency: cleanConstituency,
        district: cleanDistrict,
        state: cleanState,
        part_number: parsedPart,
        serial_number: parsedSerial,
        polling_station_name: sanitizeText(polling_station_name, 200),
        associate_name: associateMemberName,
        created_at: new Date().toISOString(),
      },
      credentials: {
        login_id: loginId,
        temp_password: tempPassword,
        note: 'Display these credentials to the voter. The voter will be prompted to change this temporary password upon first login.',
      },
    });
  } catch (error) {
    console.error('Error creating voter:', error);
    return res.status(500).json({ message: 'Internal server error while creating voter record.' });
  }
});

// GET /api/voters/:id
router.get('/:id', authenticateToken, async (req, res) => {
  const voterId = Number(req.params.id);
  const voter = await query.get(
    `SELECT v.*, u.name as associate_name, u.login_id as associate_login_id,
            u.email as associate_email, u.mobile as associate_mobile,
            ij.original_filename as import_filename, ij.created_at as imported_at
     FROM voters v
     LEFT JOIN users u ON v.associate_member_id = u.id
     LEFT JOIN import_jobs ij ON v.import_job_id = ij.id
     WHERE v.id = ?`,
    voterId
  );

  if (!voter) {
    return res.status(404).json({ message: 'Voter record not found.' });
  }

  const allowed = await canAccessVoter(req.user, voter);
  if (!allowed) {
    return res.status(403).json({ message: 'Access denied: You do not have permission to view this voter record.' });
  }

  res.json({ voter });
});

// PATCH /api/voters/:id
router.patch('/:id', authenticateToken, async (req, res) => {
  const voterId = Number(req.params.id);
  const voter = await query.get('SELECT * FROM voters WHERE id = ?', voterId);

  if (!voter) {
    return res.status(404).json({ message: 'Voter not found.' });
  }

  const user = req.user;
  const allowed = await canAccessVoter(user, voter);
  if (!allowed) {
    return res.status(403).json({ message: 'Unauthorized to modify this voter record.' });
  }

  // Explicitly block restricted political/profiling attributes
  for (const blocked of ['religion', 'caste', 'statusColor', 'hasVoteCasted']) {
    if (Object.prototype.hasOwnProperty.call(req.body, blocked)) {
      return res.status(400).json({
        message: `Field "${blocked}" is restricted and cannot be stored or modified for privacy and non-targeting compliance.`,
      });
    }
  }

  if (user.role === 'VOTER') {
    const allowSelfEdit = await getPortalSetting('allow_voter_self_edit', 'true');
    if (allowSelfEdit !== 'true') {
      return res.status(403).json({ message: 'Self-service voter profile editing is currently disabled by administrator policy.' });
    }

    const cleanAddress = req.body.address !== undefined ? sanitizeText(req.body.address, 400) : null;
    const cleanEmergency = req.body.emergency_contact !== undefined ? sanitizeText(req.body.emergency_contact, 120) : null;
    let cleanMobile = null;

    if (req.body.mobile !== undefined && String(req.body.mobile).trim() !== '') {
      cleanMobile = normalizeMobile(req.body.mobile);
      if (!cleanMobile) {
        return res.status(400).json({ message: 'Please provide a valid 10-digit mobile number.' });
      }
      if (cleanMobile !== voter.mobile) {
        const duplicate = await query.get('SELECT id FROM users WHERE mobile = ? AND id != ?', cleanMobile, voter.user_id || -1);
        if (duplicate) {
          return res.status(409).json({ message: 'This mobile number is already registered to another user.' });
        }
      }
    }

    await query.transaction(async tx => {
      const newVersion = await bumpDataVersion(tx, {
        summary: `Voter self-update: ${voter.epic_number || voter.id}`,
        recordsAffected: 1,
        source: 'PORTAL_EDIT',
        actorUserId: user.id,
      });

      await tx.run(
        `UPDATE voters SET
           address = COALESCE(?, address),
           emergency_contact = COALESCE(?, emergency_contact),
           mobile = COALESCE(?, mobile),
           data_version = ?,
           last_modified_by = ?,
           updated_at = datetime('now')
         WHERE id = ?`,
        cleanAddress,
        cleanEmergency,
        cleanMobile,
        newVersion,
        user.id,
        voterId
      );

      if (cleanMobile && voter.user_id) {
        await tx.run("UPDATE users SET mobile = ?, updated_at = datetime('now') WHERE id = ?", cleanMobile, voter.user_id);
      }
    });

    await recordAuditLog({
      req,
      userId: user.id,
      userName: user.name,
      userRole: user.role,
      action: 'UPDATE_VOTER',
      targetType: 'VOTER',
      targetId: voterId,
      details: { scope: 'SELF_EDIT' },
    });

    return res.json({ message: 'Profile updated successfully.' });
  }

  // Staff update (SUPER_ADMIN, ADMIN, ASSOCIATE_MEMBER)
  const cleanFullName = req.body.full_name !== undefined ? sanitizeText(req.body.full_name, 160) : null;
  const cleanFirstName = req.body.first_name !== undefined ? sanitizeText(req.body.first_name, 100) : null;
  const cleanSurname = req.body.surname !== undefined ? sanitizeText(req.body.surname, 80) : null;
  const cleanRelative = req.body.relative_full_name !== undefined ? sanitizeText(req.body.relative_full_name, 160) : null;
  const cleanRelType = req.body.relation_type !== undefined ? sanitizeText(req.body.relation_type, 20) : null;
  const cleanAddress = req.body.address !== undefined ? sanitizeText(req.body.address, 400) : null;
  const cleanHouse = req.body.house_number !== undefined ? sanitizeText(req.body.house_number, 60) : null;
  const cleanVillage = req.body.village !== undefined ? sanitizeText(req.body.village, 120) : null;
  const cleanSection = req.body.section_name !== undefined ? sanitizeText(req.body.section_name, 200) : null;
  const cleanWard = req.body.ward !== undefined ? sanitizeText(req.body.ward, 140) : null;
  const cleanArea = req.body.area !== undefined ? sanitizeText(req.body.area, 140) : null;
  const cleanStation = req.body.polling_station_name !== undefined ? sanitizeText(req.body.polling_station_name, 200) : null;
  const cleanConstituency = req.body.constituency !== undefined ? sanitizeText(req.body.constituency, 140) : null;
  const cleanDistrict = req.body.district !== undefined ? sanitizeText(req.body.district, 120) : null;
  const cleanState = req.body.state !== undefined ? sanitizeText(req.body.state, 80) : null;
  const cleanEmergency = req.body.emergency_contact !== undefined ? sanitizeText(req.body.emergency_contact, 120) : null;
  const cleanQual = req.body.qualification !== undefined ? sanitizeText(req.body.qualification, 100) : null;
  const cleanOcc = req.body.occupation !== undefined ? sanitizeText(req.body.occupation, 100) : null;
  const cleanIssue = req.body.civic_issue_note !== undefined ? sanitizeText(req.body.civic_issue_note, 300) : null;
  const cleanDept = req.body.civic_department !== undefined ? sanitizeText(req.body.civic_department, 100) : null;

  let cleanMobile = null;
  if (req.body.mobile !== undefined && String(req.body.mobile).trim() !== '') {
    cleanMobile = normalizeMobile(req.body.mobile);
    if (!cleanMobile) {
      return res.status(400).json({ message: 'Invalid 10-digit mobile number.' });
    }
  }

  let cleanAge = null;
  if (req.body.age !== undefined && req.body.age !== '') {
    const parsedAge = parseAge(req.body.age);
    if (!parsedAge.valid) {
      return res.status(400).json({ message: 'Age must be between 18 and 120.' });
    }
    cleanAge = parsedAge.value;
  }

  let cleanGender = null;
  if (req.body.gender !== undefined && req.body.gender !== '') {
    cleanGender = normalizeGender(req.body.gender).value;
  }

  let cleanStatus = null;
  if (req.body.status !== undefined && req.body.status !== '') {
    const upperStatus = String(req.body.status).toUpperCase();
    if (!['ACTIVE', 'INACTIVE', 'FLAGGED', 'DECEASED'].includes(upperStatus)) {
      return res.status(400).json({ message: 'Invalid status value.' });
    }
    if (user.role === 'ASSOCIATE_MEMBER' && upperStatus !== voter.status) {
      return res.status(403).json({ message: 'Only Admin or Super Admin can change voter verification status.' });
    }
    cleanStatus = upperStatus;
  }

  const parsedPart = req.body.part_number !== undefined ? parseInteger(req.body.part_number) : null;
  const parsedSerial = req.body.serial_number !== undefined ? parseInteger(req.body.serial_number) : null;
  const isDeceased = cleanStatus === 'DECEASED' ? 1 : (req.body.is_deceased !== undefined ? (req.body.is_deceased ? 1 : 0) : null);

  await query.transaction(async tx => {
    const links = await resolveMasterLinks(tx, {
      district: cleanDistrict || voter.district,
      state: cleanState || voter.state,
      constituency: cleanConstituency || voter.constituency,
      pollingStation: cleanStation || voter.polling_station_name,
      partNumber: parsedPart !== null ? parsedPart : voter.part_number,
    });

    const newVersion = await bumpDataVersion(tx, {
      summary: `Record corrected: ${voter.epic_number || voter.id}`,
      recordsAffected: 1,
      source: 'PORTAL_EDIT',
      actorUserId: user.id,
    });

    await tx.run(
      `UPDATE voters SET
         full_name = COALESCE(?, full_name),
         first_name = COALESCE(?, first_name),
         surname = COALESCE(?, surname),
         relative_full_name = COALESCE(?, relative_full_name),
         relation_type = COALESCE(?, relation_type),
         mobile = COALESCE(?, mobile),
         age = COALESCE(?, age),
         gender = COALESCE(?, gender),
         address = COALESCE(?, address),
         house_number = COALESCE(?, house_number),
         village = COALESCE(?, village),
         section_name = COALESCE(?, section_name),
         ward = COALESCE(?, ward),
         area = COALESCE(?, area),
         polling_station_name = COALESCE(?, polling_station_name),
         part_number = COALESCE(?, part_number),
         serial_number = COALESCE(?, serial_number),
         constituency = COALESCE(?, constituency),
         district = COALESCE(?, district),
         state = COALESCE(?, state),
         district_id = COALESCE(?, district_id),
         constituency_id = COALESCE(?, constituency_id),
         polling_station_id = COALESCE(?, polling_station_id),
         polling_part_id = COALESCE(?, polling_part_id),
         qualification = COALESCE(?, qualification),
         occupation = COALESCE(?, occupation),
         emergency_contact = COALESCE(?, emergency_contact),
         civic_issue_note = COALESCE(?, civic_issue_note),
         civic_department = COALESCE(?, civic_department),
         is_deceased = COALESCE(?, is_deceased),
         status = COALESCE(?, status),
         data_version = ?,
         last_modified_by = ?,
         updated_at = datetime('now')
       WHERE id = ?`,
      cleanFullName,
      cleanFirstName,
      cleanSurname,
      cleanRelative,
      cleanRelType,
      cleanMobile,
      cleanAge,
      cleanGender,
      cleanAddress,
      cleanHouse,
      cleanVillage,
      cleanSection,
      cleanWard,
      cleanArea,
      cleanStation,
      parsedPart,
      parsedSerial,
      cleanConstituency,
      cleanDistrict,
      cleanState,
      links.districtId,
      links.constituencyId,
      links.pollingStationId,
      links.pollingPartId,
      cleanQual,
      cleanOcc,
      cleanEmergency,
      cleanIssue,
      cleanDept,
      isDeceased,
      cleanStatus,
      newVersion,
      user.id,
      voterId
    );

    if (voter.user_id && (cleanFullName || cleanMobile || cleanStatus)) {
      const userStatus = cleanStatus ? (cleanStatus === 'FLAGGED' || cleanStatus === 'DECEASED' ? 'SUSPENDED' : cleanStatus) : null;
      await tx.run(
        `UPDATE users SET
           name = COALESCE(?, name),
           mobile = COALESCE(?, mobile),
           status = COALESCE(?, status),
           updated_at = datetime('now')
         WHERE id = ?`,
        cleanFullName,
        cleanMobile,
        userStatus,
        voter.user_id
      );
    }
  });

  await recordAuditLog({
    req,
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action: 'UPDATE_VOTER',
    targetType: 'VOTER',
    targetId: voterId,
    details: { updated_by: user.name, updated_fields: Object.keys(req.body || {}) },
  });

  return res.json({ message: 'Voter details updated successfully.' });
});

// PATCH /api/voters/:id/status (Toggle status)
router.patch('/:id/status', authenticateToken, requireRole('SUPER_ADMIN', 'ADMIN'), async (req, res) => {
  const voterId = Number(req.params.id);
  const { status } = req.body;

  if (!['ACTIVE', 'INACTIVE', 'FLAGGED', 'DECEASED'].includes(status)) {
    return res.status(400).json({ message: 'Invalid status. Must be ACTIVE, INACTIVE, FLAGGED, or DECEASED.' });
  }

  const voter = await query.get('SELECT * FROM voters WHERE id = ?', voterId);
  if (!voter) {
    return res.status(404).json({ message: 'Voter not found.' });
  }

  const allowed = await canAccessVoter(req.user, voter);
  if (!allowed) {
    return res.status(403).json({ message: 'Unauthorized to modify this voter.' });
  }

  await query.transaction(async tx => {
    const newVersion = await bumpDataVersion(tx, {
      summary: `Status changed to ${status} for ${voter.epic_number || voter.id}`,
      recordsAffected: 1,
      source: 'PORTAL_EDIT',
      actorUserId: req.user.id,
    });

    await tx.run(
      "UPDATE voters SET status = ?, is_deceased = ?, data_version = ?, last_modified_by = ?, updated_at = datetime('now') WHERE id = ?",
      status,
      status === 'DECEASED' ? 1 : 0,
      newVersion,
      req.user.id,
      voterId
    );

    if (voter.user_id) {
      const userStatus = status === 'FLAGGED' || status === 'DECEASED' ? 'SUSPENDED' : status;
      await tx.run("UPDATE users SET status = ?, updated_at = datetime('now') WHERE id = ?", userStatus, voter.user_id);
    }
  });

  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'TOGGLE_STATUS',
    targetType: 'VOTER',
    targetId: voterId,
    details: { old_status: voter.status, new_status: status },
  });

  res.json({ message: `Voter status changed to ${status}.` });
});

// DELETE /api/voters/:id (Super Admin only)
router.delete('/:id', authenticateToken, requireRole('SUPER_ADMIN'), async (req, res) => {
  const voterId = Number(req.params.id);
  const voter = await query.get('SELECT * FROM voters WHERE id = ?', voterId);

  if (!voter) {
    return res.status(404).json({ message: 'Voter not found.' });
  }

  await query.transaction(async tx => {
    await tx.run('DELETE FROM voters WHERE id = ?', voterId);
    if (voter.user_id) {
      await tx.run('DELETE FROM users WHERE id = ?', voter.user_id);
    }
    await bumpDataVersion(tx, {
      summary: `Voter deleted: ${voter.epic_number || voter.id}`,
      recordsAffected: 1,
      source: 'PORTAL_EDIT',
      actorUserId: req.user.id,
    });
  });

  await recordAuditLog({
    req,
    userId: req.user.id,
    userName: req.user.name,
    userRole: req.user.role,
    action: 'DELETE_VOTER',
    targetType: 'VOTER',
    targetId: voterId,
    details: { voter_name: voter.full_name, epic: voter.epic_number },
  });

  res.json({ message: 'Voter record removed successfully.' });
});

export default router;
