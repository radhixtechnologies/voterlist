import bcrypt from 'bcryptjs';
import { closeDatabase, initDatabase, query } from './db.js';

if (process.env.NODE_ENV === 'production') {
  throw new Error('The demo seed cannot run in production.');
}
await initDatabase();

console.log('--- Seeding database with realistic enterprise data ---');

await query.exec(`
  DELETE FROM sync_conflicts;
  DELETE FROM sync_logs;
  DELETE FROM device_sessions;
  DELETE FROM import_errors;
  DELETE FROM import_jobs;
  DELETE FROM data_versions;
  DELETE FROM audit_logs;
  DELETE FROM voters;
  DELETE FROM polling_parts;
  DELETE FROM polling_stations;
  DELETE FROM constituencies;
  DELETE FROM districts;
  DELETE FROM users;
  DELETE FROM portal_settings;
`);

const defaultHash = bcrypt.hashSync('Password@123', 10);
const tempHash = bcrypt.hashSync('Vote#8921', 10);

const superAdminRes = await query.run(
  `INSERT INTO users (login_id, email, mobile, password_hash, name, role, status, must_change_password)
   VALUES ('superadmin', 'superadmin@civicpulse.org', '9800000001', ?, 'Dr. Alexander Vance (Super Admin)', 'SUPER_ADMIN', 'ACTIVE', 0)`,
  defaultHash
);
const superAdminId = superAdminRes.lastInsertRowid;

const admin1Res = await query.run(
  `INSERT INTO users (login_id, email, mobile, password_hash, name, role, status, created_by, must_change_password)
   VALUES ('admin.metro', 'admin.metro@civicpulse.org', '9800000002', ?, 'Rajesh Sharma (Admin - Metro)', 'ADMIN', 'ACTIVE', ?, 0)`,
  defaultHash,
  superAdminId
);
const adminMetroId = admin1Res.lastInsertRowid;

const admin2Res = await query.run(
  `INSERT INTO users (login_id, email, mobile, password_hash, name, role, status, created_by, must_change_password)
   VALUES ('admin.central', 'admin.central@civicpulse.org', '9800000003', ?, 'Priya Nair (Admin - Central)', 'ADMIN', 'ACTIVE', ?, 0)`,
  defaultHash,
  superAdminId
);
const adminCentralId = admin2Res.lastInsertRowid;

const assoc1Res = await query.run(
  `INSERT INTO users (login_id, email, mobile, password_hash, name, role, status, created_by, managed_by_admin_id, must_change_password)
   VALUES ('assoc.rahul', 'rahul.verma@civicpulse.org', '9800000011', ?, 'Rahul Verma', 'ASSOCIATE_MEMBER', 'ACTIVE', ?, ?, 0)`,
  defaultHash,
  superAdminId,
  adminMetroId
);
const assocRahulId = assoc1Res.lastInsertRowid;

const assoc2Res = await query.run(
  `INSERT INTO users (login_id, email, mobile, password_hash, name, role, status, created_by, managed_by_admin_id, must_change_password)
   VALUES ('assoc.anita', 'anita.desai@civicpulse.org', '9800000012', ?, 'Anita Desai', 'ASSOCIATE_MEMBER', 'ACTIVE', ?, ?, 0)`,
  defaultHash,
  superAdminId,
  adminMetroId
);
const assocAnitaId = assoc2Res.lastInsertRowid;

const assoc3Res = await query.run(
  `INSERT INTO users (login_id, email, mobile, password_hash, name, role, status, created_by, managed_by_admin_id, must_change_password)
   VALUES ('assoc.vikram', 'vikram.singh@civicpulse.org', '9800000013', ?, 'Vikram Singh', 'ASSOCIATE_MEMBER', 'ACTIVE', ?, ?, 0)`,
  defaultHash,
  superAdminId,
  adminCentralId
);
const assocVikramId = assoc3Res.lastInsertRowid;

const assoc4Res = await query.run(
  `INSERT INTO users (login_id, email, mobile, password_hash, name, role, status, created_by, managed_by_admin_id, must_change_password)
   VALUES ('assoc.sneha', 'sneha.patel@civicpulse.org', '9800000014', ?, 'Sneha Patel', 'ASSOCIATE_MEMBER', 'ACTIVE', ?, ?, 0)`,
  defaultHash,
  superAdminId,
  adminCentralId
);
const assocSnehaId = assoc4Res.lastInsertRowid;

await query.run(
  `INSERT INTO data_versions (id, version_number, change_summary, records_affected, source, actor_user_id)
   VALUES (1, 1, 'Demo baseline seed', 12, 'MASTER_DATA', ?)`,
  superAdminId
);

const districtCache = new Map();
const constCache = new Map();
const stationCache = new Map();
const partCache = new Map();

async function ensureDemoMaster({ district, state, constituency, station, partNo }) {
  let dId = districtCache.get(district);
  if (!dId) {
    const r = await query.run('INSERT INTO districts (name, name_rom, state) VALUES (?, ?, ?)', district, district.toLowerCase(), state);
    dId = r.lastInsertRowid;
    districtCache.set(district, dId);
  }
  const cKey = `${dId}|${constituency}`;
  let cId = constCache.get(cKey);
  if (!cId) {
    const r = await query.run('INSERT INTO constituencies (district_id, name) VALUES (?, ?)', dId, constituency);
    cId = r.lastInsertRowid;
    constCache.set(cKey, cId);
  }
  const sKey = `${dId}|${partNo}|${station}`;
  let sId = stationCache.get(sKey);
  if (!sId) {
    const r = await query.run(
      'INSERT INTO polling_stations (district_id, constituency_id, part_number, name, name_rom) VALUES (?, ?, ?, ?, ?)',
      dId, cId, partNo, station, station.toLowerCase()
    );
    sId = r.lastInsertRowid;
    stationCache.set(sKey, sId);
  }
  const pKey = `${dId}|${partNo}`;
  let pId = partCache.get(pKey);
  if (!pId) {
    const r = await query.run(
      'INSERT INTO polling_parts (district_id, constituency_id, polling_station_id, part_number, part_name) VALUES (?, ?, ?, ?, ?)',
      dId, cId, sId, partNo, station
    );
    pId = r.lastInsertRowid;
    partCache.set(pKey, pId);
  }
  return { dId, cId, sId, pId };
}

const sampleVoters = [
  { name: 'Arjun Mehta', mobile: '9876543210', login_id: 'VOTER10025', epic: 'EPIC-ND-104921', gender: 'MALE', dob: '1992-05-14', age: 33, address: 'Flat 402, Royal Residency, Sector 14', ward: 'Ward 04 - Metro South', area: 'Sector 14 Garden', constituency: 'South Delhi Metro', district: 'South District', state: 'Delhi NCT', partNo: 101, serialNo: 12, station: 'Govt Boys Sr Sec School Sector 14', assocId: assocRahulId, status: 'ACTIVE', mustChange: 0, daysAgo: 1 },
  { name: 'Kavita Reddy', mobile: '9876543211', login_id: 'VOTER10026', epic: 'EPIC-ND-104922', gender: 'FEMALE', dob: '1998-11-20', age: 27, address: 'B-12/4, Greenfield Enclave', ward: 'Ward 02 - Metro East', area: 'Greenfield Colony', constituency: 'East Delhi Metro', district: 'East District', state: 'Delhi NCT', partNo: 102, serialNo: 19, station: 'Greenfield Primary School Booth 102', assocId: assocRahulId, status: 'ACTIVE', mustChange: 1, daysAgo: 0 },
  { name: 'Rohan Gupta', mobile: '9876543212', login_id: 'VOTER10027', epic: 'EPIC-ND-104923', gender: 'MALE', dob: '1985-03-08', age: 40, address: 'House No. 89, Old Market Road', ward: 'Ward 01 - Metro Central', area: 'Civic Centre Market', constituency: 'Central Delhi Metro', district: 'Central District', state: 'Delhi NCT', partNo: 103, serialNo: 41, station: 'Civic Centre Community Hall', assocId: assocAnitaId, status: 'ACTIVE', mustChange: 0, daysAgo: 2 },
  { name: 'Sunita Sharma', mobile: '9876543213', login_id: 'VOTER10028', epic: 'EPIC-ND-104924', gender: 'FEMALE', dob: '1990-09-17', age: 35, address: 'Plot 77, Sunrise Heights', ward: 'Ward 03 - Metro North', area: 'North Ridge', constituency: 'North Delhi Metro', district: 'North District', state: 'Delhi NCT', partNo: 104, serialNo: 8, station: 'North Ridge Model School', assocId: assocAnitaId, status: 'ACTIVE', mustChange: 0, daysAgo: 3 },
  { name: 'Amitabh Sen', mobile: '9876543214', login_id: 'VOTER10029', epic: 'EPIC-ND-104925', gender: 'MALE', dob: '1978-01-22', age: 48, address: 'Flat 10-A, Heritage Towers', ward: 'Ward 05 - West Central', area: 'Heritage Square', constituency: 'West Delhi Metro', district: 'West District', state: 'Delhi NCT', partNo: 105, serialNo: 27, station: 'Heritage Public School Booth 105', assocId: assocVikramId, status: 'ACTIVE', mustChange: 0, daysAgo: 4 },
  { name: 'Deepika Rao', mobile: '9876543215', login_id: 'VOTER10030', epic: 'EPIC-ND-104926', gender: 'FEMALE', dob: '2001-07-30', age: 24, address: '204, Lotus Apartments, Lake View', ward: 'Ward 05 - West Central', area: 'Lake View Park', constituency: 'West Delhi Metro', district: 'West District', state: 'Delhi NCT', partNo: 105, serialNo: 52, station: 'Heritage Public School Booth 105', assocId: assocVikramId, status: 'ACTIVE', mustChange: 0, daysAgo: 5 },
  { name: 'Mohammad Farooq', mobile: '9876543216', login_id: 'VOTER10031', epic: 'EPIC-ND-104927', gender: 'MALE', dob: '1982-12-11', age: 43, address: 'Lane 4, Jamia Nagar East', ward: 'Ward 04 - Metro South', area: 'Jamia Enclave', constituency: 'South Delhi Metro', district: 'South District', state: 'Delhi NCT', partNo: 101, serialNo: 63, station: 'Govt Boys Sr Sec School Sector 14', assocId: assocSnehaId, status: 'ACTIVE', mustChange: 0, daysAgo: 6 },
  { name: 'Ananya Mukherjee', mobile: '9876543217', login_id: 'VOTER10032', epic: 'EPIC-ND-104928', gender: 'FEMALE', dob: '1995-04-18', age: 30, address: 'D-56, Shantiniketan Block C', ward: 'Ward 01 - Metro Central', area: 'Shantiniketan', constituency: 'Central Delhi Metro', district: 'Central District', state: 'Delhi NCT', partNo: 103, serialNo: 74, station: 'Civic Centre Community Hall', assocId: assocSnehaId, status: 'INACTIVE', mustChange: 0, daysAgo: 7 },
  { name: 'Harpreet Singh Sandhu', mobile: '9876543218', login_id: 'VOTER10033', epic: 'EPIC-ND-104929', gender: 'MALE', dob: '1989-08-25', age: 36, address: 'Kothi 14, Punjabi Bagh West', ward: 'Ward 03 - Metro North', area: 'Punjabi Bagh Extension', constituency: 'North Delhi Metro', district: 'North District', state: 'Delhi NCT', partNo: 104, serialNo: 85, station: 'North Ridge Model School', assocId: assocRahulId, status: 'ACTIVE', mustChange: 0, daysAgo: 8 },
  { name: 'Pooja Chawla', mobile: '9876543219', login_id: 'VOTER10034', epic: 'EPIC-ND-104930', gender: 'FEMALE', dob: '1993-02-14', age: 33, address: 'Pocket 3, Sector 18, Rohini', ward: 'Ward 03 - Metro North', area: 'Sector 18 Hub', constituency: 'North Delhi Metro', district: 'North District', state: 'Delhi NCT', partNo: 104, serialNo: 91, station: 'North Ridge Model School', assocId: assocAnitaId, status: 'ACTIVE', mustChange: 0, daysAgo: 9 },
  { name: 'Suresh Kumar Yadav', mobile: '9876543220', login_id: 'VOTER10035', epic: 'EPIC-ND-104931', gender: 'MALE', dob: '1975-06-30', age: 50, address: 'Village Badarpur Main, Gali 2', ward: 'Ward 04 - Metro South', area: 'Badarpur Extension', constituency: 'South Delhi Metro', district: 'South District', state: 'Delhi NCT', partNo: 101, serialNo: 112, station: 'Govt Boys Sr Sec School Sector 14', assocId: assocVikramId, status: 'FLAGGED', mustChange: 0, daysAgo: 10 },
  { name: 'Meenakshi Iyer', mobile: '9876543221', login_id: 'VOTER10036', epic: 'EPIC-ND-104932', gender: 'FEMALE', dob: '1988-10-05', age: 37, address: 'Villa 18, Palm Meadows', ward: 'Ward 02 - Metro East', area: 'Mayur Vihar Phase 1', constituency: 'East Delhi Metro', district: 'East District', state: 'Delhi NCT', partNo: 102, serialNo: 130, station: 'Greenfield Primary School Booth 102', assocId: assocSnehaId, status: 'ACTIVE', mustChange: 0, daysAgo: 11 },
];

for (const v of sampleVoters) {
  const m = await ensureDemoMaster({
    district: v.district,
    state: v.state,
    constituency: v.constituency,
    station: v.station,
    partNo: v.partNo,
  });

  const nameParts = v.name.split(/\s+/);
  const firstName = nameParts.slice(0, -1).join(' ') || v.name;
  const surname = nameParts.length > 1 ? nameParts[nameParts.length - 1] : null;

  const userRes = await query.run(
    `INSERT INTO users (login_id, mobile, password_hash, name, role, status, created_by, must_change_password, created_at)
     VALUES (?, ?, ?, ?, 'VOTER', ?, ?, ?, datetime('now', '-' || ? || ' days'))`,
    v.login_id,
    v.mobile,
    v.mustChange ? tempHash : defaultHash,
    v.name,
    v.status === 'FLAGGED' ? 'SUSPENDED' : v.status,
    v.assocId,
    v.mustChange,
    v.daysAgo
  );

  await query.run(
    `INSERT INTO voters (
      user_id, voter_login_id, epic_number, source_record_key, full_name, first_name, surname,
      mobile, gender, dob, age, address, ward, area, polling_station_name, part_number, serial_number,
      constituency, district, state, district_id, constituency_id, polling_station_id, polling_part_id,
      associate_member_id, source_type, data_version, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PORTAL', 1, ?, datetime('now', '-' || ? || ' days'))`,
    userRes.lastInsertRowid,
    v.login_id,
    v.epic,
    `EPIC:${v.epic}`,
    v.name,
    firstName,
    surname,
    v.mobile,
    v.gender,
    v.dob,
    v.age,
    v.address,
    v.ward,
    v.area,
    v.station,
    v.partNo,
    v.serialNo,
    v.constituency,
    v.district,
    v.state,
    m.dId,
    m.cId,
    m.sId,
    m.pId,
    v.assocId,
    v.status,
    v.daysAgo
  );
}

const defaultSettings = [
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

for (const [key, value, description] of defaultSettings) {
  await query.run(
    `INSERT INTO portal_settings (key, value, description) VALUES (?, ?, ?)`,
    key, value, description
  );
}

const sampleAuditLogs = [
  { userId: superAdminId, userName: 'Dr. Alexander Vance (Super Admin)', userRole: 'SUPER_ADMIN', action: 'SYSTEM_INIT', targetType: 'SYSTEM', targetId: 'SYS_01', details: JSON.stringify({ message: 'Portal database initialized and security policies applied.' }) },
  { userId: adminMetroId, userName: 'Rajesh Sharma (Admin - Metro)', userRole: 'ADMIN', action: 'CREATE_ASSOCIATE_MEMBER', targetType: 'USER', targetId: String(assocRahulId), details: JSON.stringify({ name: 'Rahul Verma', login_id: 'assoc.rahul' }) },
  { userId: assocRahulId, userName: 'Rahul Verma', userRole: 'ASSOCIATE_MEMBER', action: 'CREATE_VOTER', targetType: 'VOTER', targetId: 'VOTER10025', details: JSON.stringify({ voter_name: 'Arjun Mehta', epic: 'EPIC-ND-104921' }) },
  { userId: assocRahulId, userName: 'Rahul Verma', userRole: 'ASSOCIATE_MEMBER', action: 'CREATE_VOTER', targetType: 'VOTER', targetId: 'VOTER10026', details: JSON.stringify({ voter_name: 'Kavita Reddy', epic: 'EPIC-ND-104922' }) },
];

for (const [idx, l] of sampleAuditLogs.entries()) {
  await query.run(
    `INSERT INTO audit_logs (user_id, user_name, user_role, action, target_type, target_id, details, ip_address, request_id, result)
     VALUES (?, ?, ?, ?, ?, ?, ?, '127.0.0.1', ?, 'SUCCESS')`,
    l.userId, l.userName, l.userRole, l.action, l.targetType, l.targetId, l.details, `seed-init-${idx + 1}`
  );
}

console.log('Seeding completed successfully!');
await closeDatabase();
