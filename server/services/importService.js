import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import * as cptable from 'xlsx/dist/cpexcel.full.mjs';
import { query, bumpDataVersion } from '../db.js';

if (typeof XLSX.set_cptable === 'function') {
  XLSX.set_cptable(cptable);
}
import { recordAuditLog } from '../middleware/logger.js';
import {
  sanitizeText,
  normalizeEpic,
  normalizeMobile,
  normalizeGender,
  parseInteger,
  parseAge,
  isRestrictedHeader,
  buildSourceRecordKey,
  escapeCsvCell,
} from '../utils/validation.js';

const STAGING_DIR = path.join(os.tmpdir(), 'civicpulse_voter_imports');

export const TARGET_SCHEMA_FIELDS = [
  { key: 'epic_number', label: 'EPIC Number (Primary ID)', required: false },
  { key: 'full_name', label: 'Full Name', required: true },
  { key: 'first_name', label: 'First / Middle Name', required: false },
  { key: 'surname', label: 'Surname / Last Name', required: false },
  { key: 'first_name_rom', label: 'First Name (Romanized)', required: false },
  { key: 'surname_rom', label: 'Surname (Romanized)', required: false },
  { key: 'relative_full_name', label: 'Relative Full Name', required: false },
  { key: 'relative_first_name', label: 'Relative First Name', required: false },
  { key: 'relative_surname', label: 'Relative Surname', required: false },
  { key: 'relation_type', label: 'Relation Type (F/H/M/O)', required: false },
  { key: 'age', label: 'Age (18-120)', required: false },
  { key: 'gender', label: 'Gender', required: false },
  { key: 'mobile', label: 'Mobile Number (10 digits)', required: false },
  { key: 'district', label: 'District', required: false },
  { key: 'district_rom', label: 'District (Romanized)', required: false },
  { key: 'state', label: 'State', required: false },
  { key: 'constituency', label: 'Assembly / Graduate Constituency', required: false },
  { key: 'part_number', label: 'Part Number', required: false },
  { key: 'serial_number', label: 'Serial Number in Part', required: false },
  { key: 'polling_station_name', label: 'Polling Station / Booth Name', required: false },
  { key: 'polling_station_name_rom', label: 'Polling Station (Romanized)', required: false },
  { key: 'village', label: 'Village / Town', required: false },
  { key: 'village_rom', label: 'Village (Romanized)', required: false },
  { key: 'address', label: 'Address', required: false },
  { key: 'section_name', label: 'Section Name / Street', required: false },
  { key: 'section_name_rom', label: 'Section Name (Romanized)', required: false },
  { key: 'section_no', label: 'Section Number', required: false },
  { key: 'house_number', label: 'House Number', required: false },
  { key: 'ward', label: 'Ward / Division', required: false },
  { key: 'area', label: 'Area / Locality', required: false },
  { key: 'qualification', label: 'Qualification', required: false },
  { key: 'occupation', label: 'Occupation', required: false },
  { key: 'source_page', label: 'Source Page', required: false },
  { key: 'source_file', label: 'Source File', required: false },
  { key: 'source_sheet', label: 'Source Sheet', required: false },
  { key: 'is_deceased', label: 'Deceased Flag (0/1)', required: false },
  { key: 'civic_issue_note', label: 'Administrative Note', required: false },
  { key: 'civic_department', label: 'Civic Department', required: false },
];

const HEADER_ALIASES = {
  epic_no: 'epic_number',
  epic: 'epic_number',
  epic_number: 'epic_number',
  epicno: 'epic_number',
  voter_id: 'epic_number',
  voterid: 'epic_number',
  id_card_no: 'epic_number',
  'पहचान_पत्र_नं': 'epic_number',

  full_name_v1: 'full_name',
  full_name: 'full_name',
  fullname: 'full_name',
  voter_name: 'full_name',
  elector_name: 'full_name',
  name: 'full_name',
  'नाम': 'full_name',

  fm_name_v1: 'first_name',
  fm_name: 'first_name',
  first_name: 'first_name',
  firstname: 'first_name',
  'पहला_नाम': 'first_name',

  lastname_v1: 'surname',
  last_name: 'surname',
  lastname: 'surname',
  surname: 'surname',
  'उपनाम': 'surname',

  fm_name_rom: 'first_name_rom',
  first_name_rom: 'first_name_rom',
  lastname_rom: 'surname_rom',
  surname_rom: 'surname_rom',

  rln_full_nm_v1: 'relative_full_name',
  relative_full_name: 'relative_full_name',
  relative_name: 'relative_full_name',
  father_husband_name: 'relative_full_name',
  guardian_name: 'relative_full_name',
  rln_fm_nm_v1: 'relative_first_name',
  rln_l_nm_v1: 'relative_surname',
  rln_type: 'relation_type',
  relation_type: 'relation_type',
  relation: 'relation_type',

  age: 'age',
  'आयु': 'age',

  gender: 'gender',
  sex: 'gender',
  'लिंग': 'gender',

  updatedmobile: 'mobile',
  updated_mobile: 'mobile',
  mobile_no: 'mobile',
  mobile: 'mobile',
  phone: 'mobile',
  contact_no: 'mobile',
  'मोबाइल': 'mobile',

  district_v1: 'district',
  district: 'district',
  'जिला': 'district',
  district_rom: 'district_rom',

  state: 'state',
  'राज्य': 'state',

  constituency: 'constituency',
  assembly_constituency: 'constituency',
  ac_name: 'constituency',
  pc_name: 'constituency',

  part_no: 'part_number',
  part_number: 'part_number',
  partno: 'part_number',
  part: 'part_number',
  booth_no: 'part_number',
  'भाग': 'part_number',

  slnoinpart: 'serial_number',
  serial_no: 'serial_number',
  serial_number: 'serial_number',
  sr_no: 'serial_number',
  sl_no: 'serial_number',

  psbuilding_name_v1: 'polling_station_name',
  polling_station: 'polling_station_name',
  polling_station_name: 'polling_station_name',
  booth_name: 'polling_station_name',
  psbuilding_name_rom: 'polling_station_name_rom',

  village_v1: 'village',
  village: 'village',
  town_village: 'village',
  village_rom: 'village_rom',

  address: 'address',
  full_address: 'address',
  residential_address: 'address',
  'पता': 'address',

  section_name_v1: 'section_name',
  section_name: 'section_name',
  section: 'section_name',
  section_name_rom: 'section_name_rom',
  section_no: 'section_no',

  c_house_no: 'house_number',
  house_no: 'house_number',
  house_number: 'house_number',
  houseno: 'house_number',

  ward: 'ward',
  ward_no: 'ward',
  area: 'area',
  locality: 'area',

  qualification_v1: 'qualification',
  qualification: 'qualification',
  occupation_v1: 'occupation',
  occupation: 'occupation',

  'पृष्ठ': 'source_page',
  source_page: 'source_page',
  'स्रोत_फाइल': 'source_file',
  source_file: 'source_file',
  'स्रोत_शीट': 'source_sheet',
  source_sheet: 'source_sheet',

  isdead: 'is_deceased',
  is_deceased: 'is_deceased',
  problem: 'civic_issue_note',
  department: 'civic_department',
};

const activeJobs = new Map();

function ensureStagingDir() {
  fs.mkdirSync(STAGING_DIR, { recursive: true });
}

function getStagingFilePath(jobUuid) {
  ensureStagingDir();
  return path.join(STAGING_DIR, `${jobUuid}.json`);
}

export function validateUploadedFileFormat(file) {
  if (!file || !file.originalname || !file.buffer) {
    return { valid: false, error: 'No file uploaded.' };
  }
  const ext = path.extname(file.originalname).toLowerCase();
  if (!['.xlsx', '.xls', '.csv'].includes(ext)) {
    return { valid: false, error: 'Unsupported file format. Only .xlsx, .xls, and .csv files are permitted.' };
  }
  const buf = file.buffer;
  if (buf.length === 0) {
    return { valid: false, error: 'Uploaded file is empty.' };
  }

  // Magic-byte validation
  if (ext === '.xlsx') {
    if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
      return { valid: false, error: 'File content does not match a valid XLSX ZIP archive.' };
    }
    return { valid: true, format: 'XLSX' };
  }
  if (ext === '.xls') {
    const isBiff = buf.length >= 4 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;
    const isXml2003 = buf.slice(0, 200).toString('utf8').includes('<?xml');
    if (!isBiff && !isXml2003) {
      return { valid: false, error: 'File content does not match a valid XLS workbook.' };
    }
    return { valid: true, format: 'XLS' };
  }
  // CSV: reject binary files containing NUL bytes
  const sample = buf.slice(0, Math.min(buf.length, 4096));
  if (sample.includes(0x00)) {
    return { valid: false, error: 'CSV file appears to contain binary NUL bytes.' };
  }
  return { valid: true, format: 'CSV' };
}

export function parseSpreadsheetBuffer(buffer, format) {
  const workbook = XLSX.read(buffer, {
    type: 'buffer',
    codepage: 65001,
    cellDates: false,
    cellFormula: false,
    cellHTML: false,
    WTF: false,
  });

  if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new Error('The uploaded workbook does not contain any sheets.');
  }

  const firstSheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', blankrows: false });

  if (!matrix || matrix.length === 0) {
    throw new Error('The uploaded file contains no rows.');
  }

  const rawHeaders = matrix[0].map((h, idx) => {
    const clean = sanitizeText(h, 120);
    return clean || `Column_${idx + 1}`;
  });

  const rows = [];
  for (let i = 1; i < matrix.length; i++) {
    const rawRow = matrix[i];
    if (!Array.isArray(rawRow)) continue;
    const obj = Object.create(null);
    let hasAnyValue = false;
    for (let c = 0; c < rawHeaders.length; c++) {
      const val = rawRow[c] !== undefined && rawRow[c] !== null ? String(rawRow[c]).trim() : '';
      if (val !== '') hasAnyValue = true;
      obj[rawHeaders[c]] = val;
    }
    if (hasAnyValue) {
      rows.push({ rowNumber: i + 1, data: obj });
    }
  }

  return {
    sheetName: firstSheetName,
    headers: rawHeaders,
    rows,
    format,
  };
}

export function detectColumnMapping(headers) {
  const mapping = {};
  const restrictedColumns = [];
  const unrecognizedColumns = [];

  for (const header of headers) {
    if (isRestrictedHeader(header)) {
      restrictedColumns.push(header);
      continue;
    }
    const key = header.trim().toLowerCase().replace(/[\s.-]+/g, '_');
    const target = HEADER_ALIASES[key] || HEADER_ALIASES[header.trim().toLowerCase()];
    if (target) {
      mapping[header] = target;
    } else {
      unrecognizedColumns.push(header);
    }
  }

  return { mapping, restrictedColumns, unrecognizedColumns };
}

function extractMappedRecord(rawData, columnMapping) {
  const rec = {};
  for (const [sourceCol, targetField] of Object.entries(columnMapping || {})) {
    if (!targetField || isRestrictedHeader(targetField) || isRestrictedHeader(sourceCol)) continue;
    const rawVal = rawData[sourceCol];
    if (rawVal === undefined || rawVal === null) continue;
    const str = String(rawVal).trim();
    if (str !== '') {
      rec[targetField] = str;
    }
  }

  // Compose full_name from first_name + surname if full_name absent
  if (!rec.full_name && (rec.first_name || rec.surname)) {
    rec.full_name = [rec.first_name, rec.surname].filter(Boolean).join(' ').trim();
  }
  if (!rec.first_name && rec.full_name) {
    const parts = rec.full_name.split(/\s+/);
    rec.first_name = parts.length > 1 ? parts.slice(0, -1).join(' ') : rec.full_name;
    if (!rec.surname && parts.length > 1) {
      rec.surname = parts[parts.length - 1];
    }
  }
  if (!rec.full_name_rom && (rec.first_name_rom || rec.surname_rom)) {
    rec.full_name_rom = [rec.first_name_rom, rec.surname_rom].filter(Boolean).join(' ').trim();
  }
  if (!rec.relative_full_name && (rec.relative_first_name || rec.relative_surname)) {
    rec.relative_full_name = [rec.relative_first_name, rec.relative_surname].filter(Boolean).join(' ').trim();
  }
  if (!rec.address) {
    const addrParts = [rec.house_number ? `H.No ${rec.house_number}` : null, rec.section_name, rec.village, rec.district]
      .filter(Boolean);
    if (addrParts.length > 0) {
      rec.address = addrParts.join(', ');
    }
  }
  if (!rec.area && (rec.village || rec.section_name)) {
    rec.area = rec.village || rec.section_name;
  }

  return rec;
}

function validateAndNormalizeRecord(rec, rowNumber) {
  const errors = [];

  const fullName = sanitizeText(rec.full_name, 160);
  if (!fullName) {
    errors.push({ field: 'full_name', errorType: 'VALIDATION_ERROR', message: 'Missing required Full Name.' });
  }

  let epicNumber = null;
  if (rec.epic_number !== undefined && rec.epic_number !== '') {
    epicNumber = normalizeEpic(rec.epic_number);
    if (!epicNumber) {
      errors.push({ field: 'epic_number', errorType: 'VALIDATION_ERROR', message: `Invalid EPIC format: "${rec.epic_number}"` });
    }
  }

  const district = sanitizeText(rec.district, 120);
  const partNumber = rec.part_number !== undefined ? parseInteger(rec.part_number) : null;
  if (rec.part_number !== undefined && rec.part_number !== '' && (partNumber === null || partNumber < 0)) {
    errors.push({ field: 'part_number', errorType: 'VALIDATION_ERROR', message: `Invalid Part Number: "${rec.part_number}"` });
  }

  const serialNumber = rec.serial_number !== undefined ? parseInteger(rec.serial_number) : null;
  if (rec.serial_number !== undefined && rec.serial_number !== '' && (serialNumber === null || serialNumber < 0)) {
    errors.push({ field: 'serial_number', errorType: 'VALIDATION_ERROR', message: `Invalid Serial Number: "${rec.serial_number}"` });
  }

  // Require EPIC OR stable roll composite identifier (never merge solely by name)
  if (!epicNumber && !(partNumber !== null && serialNumber !== null && (district || rec.polling_station_name))) {
    if (!epicNumber && !rec.village && !rec.address && !rec.house_number) {
      errors.push({
        field: 'epic_number',
        errorType: 'VALIDATION_ERROR',
        message: 'Record must have an EPIC number or identifiable Part/Serial/Location fields.',
      });
    }
  }

  const ageResult = parseAge(rec.age);
  if (!ageResult.valid) {
    errors.push({ field: 'age', errorType: 'VALIDATION_ERROR', message: `Invalid Age (must be 18-120): "${rec.age}"` });
  }

  const genderResult = normalizeGender(rec.gender);
  if (!genderResult.valid) {
    errors.push({ field: 'gender', errorType: 'VALIDATION_ERROR', message: `Invalid Gender marker: "${rec.gender}"` });
  }

  let mobile = null;
  if (rec.mobile !== undefined && rec.mobile !== '') {
    mobile = normalizeMobile(rec.mobile);
    if (!mobile) {
      errors.push({ field: 'mobile', errorType: 'VALIDATION_ERROR', message: `Invalid 10-digit Mobile: "${rec.mobile}"` });
    }
  }

  const relativeFullName = sanitizeText(rec.relative_full_name, 160);
  const houseNumber = sanitizeText(rec.house_number, 60);
  const sourceRecordKey = buildSourceRecordKey({
    epicNumber,
    district: district || sanitizeText(rec.polling_station_name, 120) || '',
    partNumber,
    serialNumber,
    fullName,
    relativeFullName,
    houseNumber,
  });

  const isDeceased = rec.is_deceased === '1' || String(rec.is_deceased).toLowerCase() === 'true' ? 1 : 0;

  return {
    valid: errors.length === 0,
    errors,
    normalized: {
      epic_number: epicNumber,
      source_record_key: sourceRecordKey,
      full_name: fullName,
      first_name: sanitizeText(rec.first_name, 100),
      surname: sanitizeText(rec.surname, 80),
      first_name_rom: sanitizeText(rec.first_name_rom, 100),
      surname_rom: sanitizeText(rec.surname_rom, 80),
      full_name_rom: sanitizeText(rec.full_name_rom, 160),
      relative_first_name: sanitizeText(rec.relative_first_name, 100),
      relative_surname: sanitizeText(rec.relative_surname, 80),
      relative_full_name: relativeFullName,
      relation_type: sanitizeText(rec.relation_type, 20),
      mobile,
      gender: genderResult.value,
      age: ageResult.value,
      address: sanitizeText(rec.address, 400),
      house_number: houseNumber,
      section_no: sanitizeText(rec.section_no, 30),
      section_name: sanitizeText(rec.section_name, 250),
      section_name_rom: sanitizeText(rec.section_name_rom, 250),
      village: sanitizeText(rec.village, 120),
      village_rom: sanitizeText(rec.village_rom, 120),
      ward: sanitizeText(rec.ward, 140),
      area: sanitizeText(rec.area, 140),
      polling_station_name: sanitizeText(rec.polling_station_name, 200),
      polling_station_name_rom: sanitizeText(rec.polling_station_name_rom, 200),
      part_number: partNumber,
      serial_number: serialNumber,
      constituency: sanitizeText(rec.constituency, 140),
      district,
      district_rom: sanitizeText(rec.district_rom, 120),
      state: sanitizeText(rec.state, 80),
      qualification: sanitizeText(rec.qualification, 100),
      occupation: sanitizeText(rec.occupation, 100),
      source_page: parseInteger(rec.source_page),
      source_file: sanitizeText(rec.source_file, 160),
      source_sheet: parseInteger(rec.source_sheet),
      is_deceased: isDeceased,
      status: isDeceased ? 'DECEASED' : null,
      civic_issue_note: sanitizeText(rec.civic_issue_note, 300),
      civic_department: sanitizeText(rec.civic_department, 100),
    },
    rowNumber,
  };
}

function hasRecordChanged(existing, incoming) {
  const fieldsToCompare = [
    'full_name',
    'surname',
    'relative_full_name',
    'mobile',
    'gender',
    'age',
    'address',
    'house_number',
    'village',
    'section_name',
    'polling_station_name',
    'part_number',
    'serial_number',
    'constituency',
    'district',
    'state',
  ];
  for (const f of fieldsToCompare) {
    const val = incoming[f];
    if (val === null || val === undefined || val === '') continue; // Never treat blank spreadsheet cells as changes
    const exVal = existing[f] === null || existing[f] === undefined ? '' : String(existing[f]).trim();
    if (String(val).trim() !== exVal) {
      return true;
    }
  }
  if (incoming.is_deceased === 1 && existing.is_deceased !== 1) return true;
  return false;
}

function detectNameConflict(existing, incoming) {
  if (!existing.full_name || !incoming.full_name) return false;
  const exNorm = existing.full_name.trim().toLowerCase().replace(/\s+/g, ' ');
  const inNorm = incoming.full_name.trim().toLowerCase().replace(/\s+/g, ' ');
  if (exNorm === inNorm) return false;
  // Allow minor whitespace/punctuation or prefix expansion, flag completely distinct names sharing same EPIC
  const exTokens = new Set(exNorm.split(' '));
  const inTokens = new Set(inNorm.split(' '));
  let overlap = 0;
  for (const t of exTokens) {
    if (inTokens.has(t)) overlap++;
  }
  return overlap === 0;
}

export async function createImportUploadSession({ file, user }) {
  const check = validateUploadedFileFormat(file);
  if (!check.valid) {
    const err = new Error(check.error);
    err.status = 400;
    throw err;
  }

  const parsed = parseSpreadsheetBuffer(file.buffer, check.format);
  const { mapping, restrictedColumns, unrecognizedColumns } = detectColumnMapping(parsed.headers);
  const jobUuid = crypto.randomUUID();

  // Save parsed rows to temp staging file
  const stagingPath = getStagingFilePath(jobUuid);
  fs.writeFileSync(
    stagingPath,
    JSON.stringify({
      originalFilename: file.originalname,
      format: check.format,
      headers: parsed.headers,
      rows: parsed.rows,
    }),
    'utf8'
  );

  const res = await query.run(
    `INSERT INTO import_jobs (
      job_uuid, original_filename, file_format, file_size_bytes,
      uploaded_by, uploaded_by_name, column_mapping, total_rows, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PREVIEWED')`,
    jobUuid,
    sanitizeText(file.originalname, 250),
    check.format,
    file.size || file.buffer.length,
    user.id,
    user.name,
    JSON.stringify(mapping),
    parsed.rows.length
  );

  return {
    jobId: res.lastInsertRowid,
    jobUuid,
    originalFilename: file.originalname,
    fileFormat: check.format,
    fileSizeBytes: file.size || file.buffer.length,
    totalRows: parsed.rows.length,
    headers: parsed.headers,
    suggestedMapping: mapping,
    restrictedColumns,
    unrecognizedColumns,
    targetFields: TARGET_SCHEMA_FIELDS,
    sampleRows: parsed.rows.slice(0, 8).map(r => r.data),
  };
}

async function lookupExistingMatches(normalizedRows) {
  const epics = [...new Set(normalizedRows.map(r => r.epic_number).filter(Boolean))];
  const keys = [...new Set(normalizedRows.map(r => r.source_record_key).filter(Boolean))];

  const byEpic = new Map();
  const byKey = new Map();

  // Chunk lookups to stay well under SQLite 999 parameter limit and PG limits
  const chunkSize = 400;
  for (let i = 0; i < epics.length; i += chunkSize) {
    const chunk = epics.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => '?').join(',');
    const found = await query.all(
      `SELECT id, epic_number, source_record_key, full_name, surname, relative_full_name, mobile, gender, age,
              address, house_number, village, section_name, polling_station_name, part_number, serial_number,
              constituency, district, state, is_deceased, status
       FROM voters WHERE UPPER(epic_number) IN (${placeholders})`,
      ...chunk.map(e => e.toUpperCase())
    );
    for (const row of found) {
      if (row.epic_number) byEpic.set(row.epic_number.toUpperCase(), row);
      if (row.source_record_key) byKey.set(row.source_record_key, row);
    }
  }

  for (let i = 0; i < keys.length; i += chunkSize) {
    const chunk = keys.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => '?').join(',');
    const found = await query.all(
      `SELECT id, epic_number, source_record_key, full_name, surname, relative_full_name, mobile, gender, age,
              address, house_number, village, section_name, polling_station_name, part_number, serial_number,
              constituency, district, state, is_deceased, status
       FROM voters WHERE source_record_key IN (${placeholders})`,
      ...chunk
    );
    for (const row of found) {
      if (row.source_record_key) byKey.set(row.source_record_key, row);
    }
  }

  return { byEpic, byKey };
}

export async function previewImportJob({ jobId, columnMapping, duplicateStrategy = 'INSERT_AND_UPDATE' }) {
  const job = await query.get('SELECT * FROM import_jobs WHERE id = ?', jobId);
  if (!job) {
    const err = new Error('Import job not found.');
    err.status = 404;
    throw err;
  }

  const stagingPath = getStagingFilePath(job.job_uuid);
  if (!fs.existsSync(stagingPath)) {
    const err = new Error('Staged import file expired or missing. Please re-upload the file.');
    err.status = 410;
    throw err;
  }

  const staged = JSON.parse(fs.readFileSync(stagingPath, 'utf8'));
  const sanitizedMapping = {};
  const mappedTargets = new Set();
  const unrecognizedColumns = [];
  const restrictedColumns = [];

  for (const header of staged.headers) {
    if (isRestrictedHeader(header)) {
      restrictedColumns.push(header);
      continue;
    }
    const target = columnMapping?.[header];
    if (target && !isRestrictedHeader(target)) {
      sanitizedMapping[header] = target;
      mappedTargets.add(target);
    } else {
      unrecognizedColumns.push(header);
    }
  }

  const missingRequiredFields = [];
  if (!mappedTargets.has('full_name') && !mappedTargets.has('first_name')) {
    missingRequiredFields.push('full_name');
  }

  const seenInFile = new Map();
  const parsedItems = [];
  const validationErrors = [];
  const conflicts = [];

  for (const row of staged.rows) {
    const mapped = extractMappedRecord(row.data, sanitizedMapping);
    const result = validateAndNormalizeRecord(mapped, row.rowNumber);

    if (!result.valid) {
      for (const e of result.errors) {
        validationErrors.push({
          rowNumber: row.rowNumber,
          epicNumber: mapped.epic_number || null,
          errorType: e.errorType,
          fieldName: e.field,
          message: e.message,
          rawRow: row.data,
        });
      }
      parsedItems.push({ rowNumber: row.rowNumber, action: 'INVALID', normalized: result.normalized, rawRow: row.data });
      continue;
    }

    const dedupeKey = result.normalized.epic_number
      ? `EPIC:${result.normalized.epic_number}`
      : result.normalized.source_record_key;

    if (seenInFile.has(dedupeKey)) {
      const firstRow = seenInFile.get(dedupeKey);
      validationErrors.push({
        rowNumber: row.rowNumber,
        epicNumber: result.normalized.epic_number,
        errorType: 'DUPLICATE_IN_FILE',
        fieldName: 'epic_number',
        message: `Duplicate record within file (first seen at row ${firstRow}).`,
        rawRow: row.data,
      });
      parsedItems.push({ rowNumber: row.rowNumber, action: 'DUPLICATE_IN_FILE', normalized: result.normalized, rawRow: row.data });
      continue;
    }

    seenInFile.set(dedupeKey, row.rowNumber);
    parsedItems.push({ rowNumber: row.rowNumber, action: 'PENDING_MATCH', normalized: result.normalized, rawRow: row.data });
  }

  const validNormalized = parsedItems.filter(p => p.action === 'PENDING_MATCH').map(p => p.normalized);
  const { byEpic, byKey } = await lookupExistingMatches(validNormalized);

  let validRows = 0;
  let invalidRows = 0;
  let duplicateRows = 0;
  let insertCount = 0;
  let updateCount = 0;
  let skipCount = 0;
  let conflictCount = 0;

  for (const item of parsedItems) {
    if (item.action === 'INVALID') {
      invalidRows++;
      continue;
    }
    if (item.action === 'DUPLICATE_IN_FILE') {
      duplicateRows++;
      continue;
    }

    validRows++;
    const n = item.normalized;
    const existing =
      (n.epic_number && byEpic.get(n.epic_number.toUpperCase())) ||
      byKey.get(n.source_record_key) ||
      null;

    if (!existing) {
      item.action = 'INSERT';
      insertCount++;
    } else if (detectNameConflict(existing, n)) {
      item.action = 'CONFLICT';
      item.existingId = existing.id;
      conflictCount++;
      conflicts.push({
        rowNumber: item.rowNumber,
        epicNumber: n.epic_number,
        existingName: existing.full_name,
        incomingName: n.full_name,
        existingDistrict: existing.district,
        incomingDistrict: n.district,
        message: `EPIC ${n.epic_number || n.source_record_key} matches existing voter "${existing.full_name}" but uploaded name is "${n.full_name}".`,
      });
    } else if (duplicateStrategy === 'INSERT_ONLY' || duplicateStrategy === 'SKIP_EXISTING') {
      item.action = 'SKIP_EXISTING';
      skipCount++;
    } else if (!hasRecordChanged(existing, n)) {
      item.action = 'SKIP_UNCHANGED';
      skipCount++;
    } else {
      item.action = 'UPDATE';
      item.existingId = existing.id;
      updateCount++;
    }
  }

  await query.run(
    `UPDATE import_jobs
     SET column_mapping = ?, duplicate_strategy = ?, total_rows = ?, valid_rows = ?,
         invalid_rows = ?, duplicate_rows = ?, conflict_rows = ?, updated_at = datetime('now')
     WHERE id = ?`,
    JSON.stringify(sanitizedMapping),
    duplicateStrategy,
    staged.rows.length,
    validRows,
    invalidRows,
    duplicateRows,
    conflictCount,
    jobId
  );

  return {
    jobId,
    totalRows: staged.rows.length,
    validRows,
    invalidRows,
    duplicateRows,
    insertCount,
    updateCount,
    skipCount,
    conflictCount,
    missingRequiredFields,
    unrecognizedColumns,
    restrictedColumns,
    validationErrors: validationErrors.slice(0, 100),
    conflicts: conflicts.slice(0, 50),
    samplePreview: parsedItems.slice(0, 15).map(p => ({
      rowNumber: p.rowNumber,
      action: p.action,
      epic_number: p.normalized.epic_number,
      full_name: p.normalized.full_name,
      district: p.normalized.district,
      part_number: p.normalized.part_number,
      serial_number: p.normalized.serial_number,
    })),
  };
}

class MasterLookupCache {
  constructor() {
    this.districts = new Map();
    this.constituencies = new Map();
    this.stations = new Map();
    this.parts = new Map();
  }

  async resolve(tx, rec) {
    let districtId = null;
    let constituencyId = null;
    let pollingStationId = null;
    let pollingPartId = null;

    if (rec.district) {
      const dKey = rec.district.toLowerCase();
      if (this.districts.has(dKey)) {
        districtId = this.districts.get(dKey);
      } else {
        let row = await tx.get('SELECT id FROM districts WHERE LOWER(name) = LOWER(?)', rec.district);
        if (!row) {
          const ins = await tx.run(
            'INSERT INTO districts (name, name_rom, state) VALUES (?, ?, ?)',
            rec.district,
            rec.district_rom || rec.district.toLowerCase(),
            rec.state || 'Bihar'
          );
          districtId = ins.lastInsertRowid;
        } else {
          districtId = row.id;
        }
        this.districts.set(dKey, districtId);
      }
    }

    if (rec.constituency && districtId) {
      const cKey = `${districtId}|${rec.constituency.toLowerCase()}`;
      if (this.constituencies.has(cKey)) {
        constituencyId = this.constituencies.get(cKey);
      } else {
        let row = await tx.get(
          'SELECT id FROM constituencies WHERE district_id = ? AND LOWER(name) = LOWER(?)',
          districtId,
          rec.constituency
        );
        if (!row) {
          const ins = await tx.run(
            'INSERT INTO constituencies (district_id, name) VALUES (?, ?)',
            districtId,
            rec.constituency
          );
          constituencyId = ins.lastInsertRowid;
        } else {
          constituencyId = row.id;
        }
        this.constituencies.set(cKey, constituencyId);
      }
    }

    if (rec.polling_station_name && districtId) {
      const sKey = `${districtId}|${rec.part_number ?? -1}|${rec.polling_station_name.toLowerCase()}`;
      if (this.stations.has(sKey)) {
        pollingStationId = this.stations.get(sKey);
      } else {
        let row = await tx.get(
          'SELECT id FROM polling_stations WHERE district_id = ? AND COALESCE(part_number, -1) = COALESCE(?, -1) AND LOWER(name) = LOWER(?)',
          districtId,
          rec.part_number,
          rec.polling_station_name
        );
        if (!row) {
          const ins = await tx.run(
            'INSERT INTO polling_stations (district_id, constituency_id, part_number, name, name_rom) VALUES (?, ?, ?, ?, ?)',
            districtId,
            constituencyId,
            rec.part_number,
            rec.polling_station_name,
            rec.polling_station_name_rom || rec.polling_station_name.toLowerCase()
          );
          pollingStationId = ins.lastInsertRowid;
        } else {
          pollingStationId = row.id;
        }
        this.stations.set(sKey, pollingStationId);
      }
    }

    if (rec.part_number !== null && rec.part_number !== undefined && districtId) {
      const pKey = `${districtId}|${rec.part_number}`;
      if (this.parts.has(pKey)) {
        pollingPartId = this.parts.get(pKey);
      } else {
        let row = await tx.get(
          'SELECT id FROM polling_parts WHERE district_id = ? AND part_number = ?',
          districtId,
          rec.part_number
        );
        if (!row) {
          const ins = await tx.run(
            'INSERT INTO polling_parts (district_id, constituency_id, polling_station_id, part_number, part_name) VALUES (?, ?, ?, ?, ?)',
            districtId,
            constituencyId,
            pollingStationId,
            rec.part_number,
            rec.polling_station_name || `Part ${rec.part_number}`
          );
          pollingPartId = ins.lastInsertRowid;
        } else {
          pollingPartId = row.id;
        }
        this.parts.set(pKey, pollingPartId);
      }
    }

    return { districtId, constituencyId, pollingStationId, pollingPartId };
  }
}

export async function runImportExecution({
  jobId,
  columnMapping,
  duplicateStrategy = 'INSERT_AND_UPDATE',
  batchSize = 500,
  resolveConflictsAsSkip = true,
  actorUser,
  req = null,
}) {
  const job = await query.get('SELECT * FROM import_jobs WHERE id = ?', jobId);
  if (!job) throw new Error('Import job not found.');

  const stagingPath = getStagingFilePath(job.job_uuid);
  if (!fs.existsSync(stagingPath)) {
    throw new Error('Staged import data not found. Please upload the file again.');
  }

  const startedMs = Date.now();
  const safeBatchSize = Math.min(2000, Math.max(50, parseInt(batchSize) || 500));
  const activeMapping = columnMapping || JSON.parse(job.column_mapping || '{}');
  const staged = JSON.parse(fs.readFileSync(stagingPath, 'utf8'));

  await query.run(
    `UPDATE import_jobs
     SET status = 'PROCESSING', batch_size = ?, duplicate_strategy = ?, column_mapping = ?,
         cancel_requested = 0, started_at = datetime('now'), updated_at = datetime('now')
     WHERE id = ?`,
    safeBatchSize,
    duplicateStrategy,
    JSON.stringify(activeMapping),
    jobId
  );
  await query.run('DELETE FROM import_errors WHERE import_job_id = ?', jobId);

  const seenInFile = new Map();
  const preparedRows = [];
  const pendingErrors = [];

  for (const row of staged.rows) {
    const mapped = extractMappedRecord(row.data, activeMapping);
    const val = validateAndNormalizeRecord(mapped, row.rowNumber);
    if (!val.valid) {
      for (const e of val.errors) {
        pendingErrors.push({
          rowNumber: row.rowNumber,
          epicNumber: val.normalized.epic_number,
          errorType: e.errorType,
          fieldName: e.field,
          message: e.message,
          rawRow: row.data,
        });
      }
      preparedRows.push({ rowNumber: row.rowNumber, status: 'INVALID', normalized: val.normalized, rawRow: row.data });
      continue;
    }

    const dedupeKey = val.normalized.epic_number
      ? `EPIC:${val.normalized.epic_number}`
      : val.normalized.source_record_key;
    if (seenInFile.has(dedupeKey)) {
      pendingErrors.push({
        rowNumber: row.rowNumber,
        epicNumber: val.normalized.epic_number,
        errorType: 'DUPLICATE_IN_FILE',
        fieldName: 'epic_number',
        message: `Duplicate record in file (first seen at row ${seenInFile.get(dedupeKey)}).`,
        rawRow: row.data,
      });
      preparedRows.push({ rowNumber: row.rowNumber, status: 'DUPLICATE_IN_FILE', normalized: val.normalized, rawRow: row.data });
      continue;
    }
    seenInFile.set(dedupeKey, row.rowNumber);
    preparedRows.push({ rowNumber: row.rowNumber, status: 'VALID', normalized: val.normalized, rawRow: row.data });
  }

  let insertedRows = 0;
  let updatedRows = 0;
  let skippedRows = 0;
  let invalidRows = preparedRows.filter(r => r.status === 'INVALID').length;
  let duplicateRows = preparedRows.filter(r => r.status === 'DUPLICATE_IN_FILE').length;
  let conflictRows = 0;
  let processedRows = invalidRows + duplicateRows;
  let cancelled = false;
  let failedBatches = 0;

  // Record initial validation errors in batches
  for (let i = 0; i < pendingErrors.length; i += 200) {
    const slice = pendingErrors.slice(i, i + 200);
    await query.transaction(async tx => {
      for (const e of slice) {
        await tx.run(
          `INSERT INTO import_errors (import_job_id, row_number, epic_number, error_type, field_name, error_message, raw_row_json)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          jobId,
          e.rowNumber,
          e.epicNumber,
          e.errorType,
          e.fieldName,
          e.message,
          JSON.stringify(e.rawRow)
        );
      }
    });
  }

  const validItems = preparedRows.filter(r => r.status === 'VALID');
  const masterCache = new MasterLookupCache();

  // Reserve a single monotonic data_version for this import run
  const importVersion = await bumpDataVersion(query, {
    summary: `Bulk import job #${jobId}: ${job.original_filename}`,
    recordsAffected: validItems.length,
    source: 'BULK_IMPORT',
    actorUserId: actorUser?.id || null,
  });

  for (let start = 0; start < validItems.length; start += safeBatchSize) {
    const checkCancel = await query.get('SELECT cancel_requested FROM import_jobs WHERE id = ?', jobId);
    if (checkCancel?.cancel_requested === 1) {
      cancelled = true;
      break;
    }

    const batch = validItems.slice(start, start + safeBatchSize);
    const { byEpic, byKey } = await lookupExistingMatches(batch.map(b => b.normalized));

    try {
      await query.transaction(async tx => {
        for (const item of batch) {
          const n = item.normalized;
          const existing =
            (n.epic_number && byEpic.get(n.epic_number.toUpperCase())) ||
            byKey.get(n.source_record_key) ||
            null;

          if (!existing) {
            const links = await masterCache.resolve(tx, n);
            await tx.run(
              `INSERT INTO voters (
                epic_number, source_record_key, full_name, first_name, surname,
                first_name_rom, surname_rom, full_name_rom,
                relative_first_name, relative_surname, relative_full_name, relation_type,
                mobile, gender, age, address, house_number, section_no, section_name, section_name_rom,
                village, village_rom, ward, area, polling_station_name, polling_station_name_rom,
                part_number, serial_number, constituency, district, district_rom, state,
                district_id, constituency_id, polling_station_id, polling_part_id,
                qualification, occupation, is_deceased, civic_issue_note, civic_department,
                source_type, import_job_id, source_file, source_sheet, source_page,
                data_version, last_modified_by, status
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'IMPORT', ?, ?, ?, ?, ?, ?, ?)`,
              n.epic_number,
              n.source_record_key,
              n.full_name,
              n.first_name,
              n.surname,
              n.first_name_rom,
              n.surname_rom,
              n.full_name_rom,
              n.relative_first_name,
              n.relative_surname,
              n.relative_full_name,
              n.relation_type,
              n.mobile,
              n.gender,
              n.age,
              n.address || '',
              n.house_number,
              n.section_no,
              n.section_name,
              n.section_name_rom,
              n.village,
              n.village_rom,
              n.ward || '',
              n.area || '',
              n.polling_station_name,
              n.polling_station_name_rom,
              n.part_number,
              n.serial_number,
              n.constituency || '',
              n.district || '',
              n.district_rom,
              n.state || '',
              links.districtId,
              links.constituencyId,
              links.pollingStationId,
              links.pollingPartId,
              n.qualification,
              n.occupation,
              n.is_deceased,
              n.civic_issue_note,
              n.civic_department,
              jobId,
              n.source_file || job.original_filename,
              n.source_sheet,
              n.source_page,
              importVersion,
              actorUser?.id || null,
              n.is_deceased ? 'DECEASED' : 'ACTIVE'
            );
            insertedRows++;
          } else if (detectNameConflict(existing, n) && resolveConflictsAsSkip) {
            conflictRows++;
            skippedRows++;
            await tx.run(
              `INSERT INTO import_errors (import_job_id, row_number, epic_number, error_type, field_name, error_message, raw_row_json)
               VALUES (?, ?, ?, 'CONFLICT', 'full_name', ?, ?)`,
              jobId,
              item.rowNumber,
              n.epic_number,
              `Conflict: existing "${existing.full_name}" vs uploaded "${n.full_name}"`,
              JSON.stringify(item.rawRow)
            );
          } else if (duplicateStrategy === 'INSERT_ONLY' || duplicateStrategy === 'SKIP_EXISTING') {
            skippedRows++;
          } else if (!hasRecordChanged(existing, n)) {
            skippedRows++;
          } else {
            const links = await masterCache.resolve(tx, n);
            await tx.run(
              `UPDATE voters SET
                 full_name = COALESCE(?, full_name),
                 first_name = COALESCE(?, first_name),
                 surname = COALESCE(?, surname),
                 first_name_rom = COALESCE(?, first_name_rom),
                 surname_rom = COALESCE(?, surname_rom),
                 full_name_rom = COALESCE(?, full_name_rom),
                 relative_first_name = COALESCE(?, relative_first_name),
                 relative_surname = COALESCE(?, relative_surname),
                 relative_full_name = COALESCE(?, relative_full_name),
                 relation_type = COALESCE(?, relation_type),
                 mobile = COALESCE(?, mobile),
                 gender = COALESCE(?, gender),
                 age = COALESCE(?, age),
                 address = COALESCE(NULLIF(?, ''), address),
                 house_number = COALESCE(?, house_number),
                 section_no = COALESCE(?, section_no),
                 section_name = COALESCE(?, section_name),
                 section_name_rom = COALESCE(?, section_name_rom),
                 village = COALESCE(?, village),
                 village_rom = COALESCE(?, village_rom),
                 ward = COALESCE(NULLIF(?, ''), ward),
                 area = COALESCE(NULLIF(?, ''), area),
                 polling_station_name = COALESCE(?, polling_station_name),
                 polling_station_name_rom = COALESCE(?, polling_station_name_rom),
                 part_number = COALESCE(?, part_number),
                 serial_number = COALESCE(?, serial_number),
                 constituency = COALESCE(NULLIF(?, ''), constituency),
                 district = COALESCE(NULLIF(?, ''), district),
                 district_rom = COALESCE(?, district_rom),
                 state = COALESCE(NULLIF(?, ''), state),
                 district_id = COALESCE(?, district_id),
                 constituency_id = COALESCE(?, constituency_id),
                 polling_station_id = COALESCE(?, polling_station_id),
                 polling_part_id = COALESCE(?, polling_part_id),
                 qualification = COALESCE(?, qualification),
                 occupation = COALESCE(?, occupation),
                 is_deceased = CASE WHEN ? = 1 THEN 1 ELSE is_deceased END,
                 status = CASE WHEN ? = 1 THEN 'DECEASED' ELSE status END,
                 import_job_id = ?,
                 data_version = ?,
                 last_modified_by = ?,
                 updated_at = datetime('now')
               WHERE id = ?`,
              n.full_name,
              n.first_name,
              n.surname,
              n.first_name_rom,
              n.surname_rom,
              n.full_name_rom,
              n.relative_first_name,
              n.relative_surname,
              n.relative_full_name,
              n.relation_type,
              n.mobile,
              n.gender,
              n.age,
              n.address,
              n.house_number,
              n.section_no,
              n.section_name,
              n.section_name_rom,
              n.village,
              n.village_rom,
              n.ward,
              n.area,
              n.polling_station_name,
              n.polling_station_name_rom,
              n.part_number,
              n.serial_number,
              n.constituency,
              n.district,
              n.district_rom,
              n.state,
              links.districtId,
              links.constituencyId,
              links.pollingStationId,
              links.pollingPartId,
              n.qualification,
              n.occupation,
              n.is_deceased,
              n.is_deceased,
              jobId,
              importVersion,
              actorUser?.id || null,
              existing.id
            );
            updatedRows++;
          }
        }
      });
    } catch (batchErr) {
      failedBatches++;
      for (const item of batch) {
        invalidRows++;
        await query.run(
          `INSERT INTO import_errors (import_job_id, row_number, epic_number, error_type, field_name, error_message, raw_row_json)
           VALUES (?, ?, ?, 'BATCH_DB_ERROR', 'batch', ?, ?)`,
          jobId,
          item.rowNumber,
          item.normalized.epic_number,
          `Batch rolled back: ${batchErr.message}`,
          JSON.stringify(item.rawRow)
        );
      }
    }

    processedRows += batch.length;
    await query.run(
      `UPDATE import_jobs
       SET processed_rows = ?, inserted_rows = ?, updated_rows = ?, skipped_rows = ?,
           invalid_rows = ?, conflict_rows = ?, updated_at = datetime('now')
       WHERE id = ?`,
      processedRows,
      insertedRows,
      updatedRows,
      skippedRows,
      invalidRows,
      conflictRows,
      jobId
    );
  }

  const durationMs = Date.now() - startedMs;
  const finalStatus = cancelled
    ? 'CANCELLED'
    : failedBatches > 0 || invalidRows > 0 || conflictRows > 0
      ? 'COMPLETED_WITH_ERRORS'
      : 'COMPLETED';

  await query.run(
    `UPDATE import_jobs
     SET status = ?, processed_rows = ?, inserted_rows = ?, updated_rows = ?, skipped_rows = ?,
         invalid_rows = ?, duplicate_rows = ?, conflict_rows = ?,
         completed_at = datetime('now'), duration_ms = ?,
         error_summary = ?, updated_at = datetime('now')
     WHERE id = ?`,
    finalStatus,
    processedRows,
    insertedRows,
    updatedRows,
    skippedRows,
    invalidRows,
    duplicateRows,
    conflictRows,
    durationMs,
    failedBatches > 0 ? `${failedBatches} batch(es) rolled back due to database errors.` : null,
    jobId
  );

  await recordAuditLog({
    req,
    userId: actorUser?.id || null,
    userName: actorUser?.name || 'System',
    userRole: actorUser?.role || 'SUPER_ADMIN',
    action: 'BULK_IMPORT_VOTERS',
    targetType: 'IMPORT_JOB',
    targetId: jobId,
    result: finalStatus === 'FAILED' ? 'FAILURE' : 'SUCCESS',
    details: {
      filename: job.original_filename,
      status: finalStatus,
      total_rows: staged.rows.length,
      inserted: insertedRows,
      updated: updatedRows,
      skipped: skippedRows,
      invalid: invalidRows,
      conflicts: conflictRows,
      duration_ms: durationMs,
    },
  });

  // Clean up staging file after completion
  try {
    if (fs.existsSync(stagingPath)) fs.unlinkSync(stagingPath);
  } catch {}

  return query.get('SELECT * FROM import_jobs WHERE id = ?', jobId);
}

export function startImportBackground(options) {
  const promise = runImportExecution(options)
    .catch(async err => {
      console.error(`Import job ${options.jobId} failed:`, err);
      await query.run(
        `UPDATE import_jobs SET status = 'FAILED', error_summary = ?, completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
        err.message,
        options.jobId
      );
    })
    .finally(() => {
      activeJobs.delete(options.jobId);
    });
  activeJobs.set(options.jobId, promise);
  return promise;
}

export async function generateImportErrorCsv(jobId) {
  const errors = await query.all(
    `SELECT row_number, epic_number, error_type, field_name, error_message, created_at
     FROM import_errors
     WHERE import_job_id = ?
     ORDER BY row_number ASC`,
    jobId
  );
  const headers = ['Row Number', 'EPIC Number', 'Error Type', 'Field', 'Error Message', 'Logged At'];
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...errors.map(e =>
      [e.row_number, e.epic_number, e.error_type, e.field_name, e.error_message, e.created_at]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];
  return '\uFEFF' + lines.join('\n');
}
