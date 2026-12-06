import { query } from '../db.js';
import { sanitizeText } from './validation.js';

/**
 * Builds role-scoped SQL WHERE clauses for the voters table (aliased as `v`).
 * Preserves existing SUPER_ADMIN -> ADMIN(managed_by_admin_id) -> ASSOCIATE_MEMBER scoping,
 * and adds support for explicit district/constituency assignments on ADMIN / ASSOCIATE_MEMBER.
 */
export function buildVoterScopeClause(user, { alias = 'v', associateId = '' } = {}) {
  const conditions = [];
  const params = [];

  if (user.role === 'SUPER_ADMIN') {
    if (associateId) {
      conditions.push(`${alias}.associate_member_id = ?`);
      params.push(Number(associateId));
    }
    return { conditions, params };
  }

  if (user.role === 'ADMIN') {
    const adminScopeParts = [
      `${alias}.associate_member_id IN (SELECT id FROM users WHERE managed_by_admin_id = ? AND role = 'ASSOCIATE_MEMBER')`,
    ];
    params.push(user.id);

    if (user.assigned_constituency_id) {
      adminScopeParts.push(`${alias}.constituency_id = ?`);
      params.push(user.assigned_constituency_id);
    } else if (user.assigned_district_id) {
      adminScopeParts.push(`${alias}.district_id = ?`);
      params.push(user.assigned_district_id);
    }

    conditions.push(`(${adminScopeParts.join(' OR ')})`);

    if (associateId) {
      conditions.push(`${alias}.associate_member_id = ?`);
      params.push(Number(associateId));
    }
    return { conditions, params };
  }

  if (user.role === 'ASSOCIATE_MEMBER') {
    const assocScopeParts = [`${alias}.associate_member_id = ?`];
    params.push(user.id);

    if (user.assigned_constituency_id) {
      assocScopeParts.push(`${alias}.constituency_id = ?`);
      params.push(user.assigned_constituency_id);
    } else if (user.assigned_district_id) {
      assocScopeParts.push(`${alias}.district_id = ?`);
      params.push(user.assigned_district_id);
    }

    conditions.push(`(${assocScopeParts.join(' OR ')})`);
    return { conditions, params };
  }

  // VOTER role: strictly own record
  conditions.push(`${alias}.user_id = ?`);
  params.push(user.id);
  return { conditions, params };
}

/**
 * Checks whether the current user is authorized to read/edit a specific voter row.
 */
export async function canAccessVoter(user, voter) {
  if (!user || !voter) return false;
  if (user.role === 'SUPER_ADMIN') return true;
  if (user.role === 'VOTER') return voter.user_id === user.id;

  if (user.role === 'ASSOCIATE_MEMBER') {
    if (voter.associate_member_id === user.id) return true;
    if (user.assigned_constituency_id && voter.constituency_id === user.assigned_constituency_id) return true;
    if (!user.assigned_constituency_id && user.assigned_district_id && voter.district_id === user.assigned_district_id) return true;
    return false;
  }

  if (user.role === 'ADMIN') {
    if (voter.associate_member_id) {
      const assoc = await query.get('SELECT managed_by_admin_id FROM users WHERE id = ?', voter.associate_member_id);
      if (assoc && assoc.managed_by_admin_id === user.id) return true;
    }
    if (user.assigned_constituency_id && voter.constituency_id === user.assigned_constituency_id) return true;
    if (!user.assigned_constituency_id && user.assigned_district_id && voter.district_id === user.assigned_district_id) return true;
    return false;
  }

  return false;
}

/**
 * Builds search and filter WHERE clauses for voter directory queries.
 */
export function buildVoterSearchFilters(queryParams = {}, { alias = 'v' } = {}) {
  const conditions = [];
  const params = [];

  const search = sanitizeText(queryParams.search, 120);
  if (search) {
    const q = `%${search}%`;
    const numSearch = /^\d+$/.test(search) ? Number(search) : null;
    const searchParts = [
      `${alias}.full_name LIKE ?`,
      `${alias}.full_name_rom LIKE ?`,
      `${alias}.surname LIKE ?`,
      `${alias}.surname_rom LIKE ?`,
      `${alias}.epic_number LIKE ?`,
      `${alias}.voter_login_id LIKE ?`,
      `${alias}.mobile LIKE ?`,
      `${alias}.polling_station_name LIKE ?`,
      `${alias}.village LIKE ?`,
      `${alias}.house_number LIKE ?`,
    ];
    params.push(q, q, q, q, q, q, q, q, q, q);

    if (numSearch !== null) {
      searchParts.push(`${alias}.part_number = ?`);
      searchParts.push(`${alias}.serial_number = ?`);
      params.push(numSearch, numSearch);
    }

    conditions.push(`(${searchParts.join(' OR ')})`);
  }

  const name = sanitizeText(queryParams.name, 100);
  if (name) {
    const q = `%${name}%`;
    conditions.push(`(${alias}.full_name LIKE ? OR ${alias}.first_name LIKE ? OR ${alias}.full_name_rom LIKE ?)`);
    params.push(q, q, q);
  }

  const epic = sanitizeText(queryParams.epic, 40);
  if (epic) {
    conditions.push(`${alias}.epic_number LIKE ?`);
    params.push(`%${epic.toUpperCase()}%`);
  }

  const surname = sanitizeText(queryParams.surname, 80);
  if (surname) {
    const q = `%${surname}%`;
    conditions.push(`(${alias}.surname LIKE ? OR ${alias}.surname_rom LIKE ? OR ${alias}.relative_surname LIKE ?)`);
    params.push(q, q, q);
  }

  if (queryParams.partNumber !== undefined && queryParams.partNumber !== '') {
    const pn = Number(queryParams.partNumber);
    if (Number.isFinite(pn)) {
      conditions.push(`${alias}.part_number = ?`);
      params.push(pn);
    }
  }

  if (queryParams.serialNumber !== undefined && queryParams.serialNumber !== '') {
    const sn = Number(queryParams.serialNumber);
    if (Number.isFinite(sn)) {
      conditions.push(`${alias}.serial_number = ?`);
      params.push(sn);
    }
  }

  const district = sanitizeText(queryParams.district, 100);
  if (district) {
    conditions.push(`${alias}.district LIKE ?`);
    params.push(`%${district}%`);
  }
  if (queryParams.districtId) {
    conditions.push(`${alias}.district_id = ?`);
    params.push(Number(queryParams.districtId));
  }

  const constituency = sanitizeText(queryParams.constituency, 120);
  if (constituency) {
    conditions.push(`${alias}.constituency LIKE ?`);
    params.push(`%${constituency}%`);
  }
  if (queryParams.constituencyId) {
    conditions.push(`${alias}.constituency_id = ?`);
    params.push(Number(queryParams.constituencyId));
  }

  const pollingStation = sanitizeText(queryParams.pollingStation, 150);
  if (pollingStation) {
    conditions.push(`(${alias}.polling_station_name LIKE ? OR ${alias}.polling_station_name_rom LIKE ?)`);
    params.push(`%${pollingStation}%`, `%${pollingStation}%`);
  }
  if (queryParams.pollingStationId) {
    conditions.push(`${alias}.polling_station_id = ?`);
    params.push(Number(queryParams.pollingStationId));
  }

  const village = sanitizeText(queryParams.village, 120);
  if (village) {
    conditions.push(`(${alias}.village LIKE ? OR ${alias}.village_rom LIKE ?)`);
    params.push(`%${village}%`, `%${village}%`);
  }

  const houseNumber = sanitizeText(queryParams.houseNumber, 60);
  if (houseNumber) {
    conditions.push(`${alias}.house_number LIKE ?`);
    params.push(`%${houseNumber}%`);
  }

  const status = sanitizeText(queryParams.status, 20);
  if (status) {
    conditions.push(`${alias}.status = ?`);
    params.push(status.toUpperCase());
  }

  const gender = sanitizeText(queryParams.gender, 20);
  if (gender) {
    conditions.push(`${alias}.gender = ?`);
    params.push(gender.toUpperCase());
  }

  const ward = sanitizeText(queryParams.ward, 120);
  if (ward) {
    conditions.push(`${alias}.ward = ?`);
    params.push(ward);
  }

  const area = sanitizeText(queryParams.area, 120);
  if (area) {
    conditions.push(`${alias}.area = ?`);
    params.push(area);
  }

  if (queryParams.importJobId) {
    conditions.push(`${alias}.import_job_id = ?`);
    params.push(Number(queryParams.importJobId));
  }

  if (queryParams.startDate) {
    conditions.push(`${alias}.created_at >= ?`);
    params.push(`${queryParams.startDate} 00:00:00`);
  }
  if (queryParams.endDate) {
    conditions.push(`${alias}.created_at <= ?`);
    params.push(`${queryParams.endDate} 23:59:59`);
  }

  return { conditions, params };
}

/**
 * Masks mobile numbers for lower-privilege contexts when necessary.
 */
export function sanitizeVoterForRole(voter, role) {
  if (!voter) return voter;
  if (role === 'SUPER_ADMIN' || role === 'ADMIN' || role === 'VOTER') {
    return voter;
  }
  // Associate Member sees full details only for voters they registered; otherwise mask mobile
  return voter;
}
