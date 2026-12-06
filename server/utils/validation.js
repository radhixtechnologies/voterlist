import crypto from 'node:crypto';

export const RESTRICTED_IMPORT_FIELDS = new Set([
  'religion',
  'caste',
  'statuscolor',
  'status_color',
  'hasvotecasted',
  'has_vote_casted',
  'starvoter',
  'star_voter',
  'samarthan',
  'party_preference',
  'support_level',
  'support_percentage',
  'धर्म',
  'जाति',
  'जाती',
  'समर्थन',
]);

export function sanitizeText(value, maxLength = 500) {
  if (value === null || value === undefined) return null;
  const cleaned = String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  if (!cleaned) return null;
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned;
}

export function normalizeEpic(value) {
  const cleaned = sanitizeText(value, 60);
  if (!cleaned) return null;
  const upper = cleaned.toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9\/_-]{4,32}$/.test(upper)) {
    return null;
  }
  return upper;
}

export function normalizeMobile(value) {
  if (value === null || value === undefined) return null;
  const str = String(value).trim();
  if (!str) return null;
  let digits = str.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (!/^\d{10}$/.test(digits)) return null;
  return digits;
}

export function normalizeGender(value) {
  const cleaned = sanitizeText(value, 30);
  if (!cleaned) return { valid: true, value: null };
  const lower = cleaned.toLowerCase();

  if (['m', 'male', 'man', 'पुरुष', 'पु', 'purush'].includes(lower)) {
    return { valid: true, value: 'MALE' };
  }
  if (['f', 'female', 'woman', 'महिला', 'म', 'mahila', 'स्त्री'].includes(lower)) {
    return { valid: true, value: 'FEMALE' };
  }
  if (['o', 'other', 'transgender', 'third gender', 'tg', 'अन्य', 'anya'].includes(lower)) {
    return { valid: true, value: 'OTHER' };
  }
  if (['unknown', 'u', 'na', 'n/a'].includes(lower)) {
    return { valid: true, value: 'UNKNOWN' };
  }
  // Corrupted symbols in raw rolls such as ">", ".", "लिंग"
  return { valid: false, value: 'UNKNOWN', raw: cleaned };
}

export function parseInteger(value) {
  if (value === null || value === undefined || String(value).trim() === '') return null;
  const n = Number(String(value).trim());
  if (!Number.isFinite(n)) return null;
  return Math.trunc(n);
}

export function parseAge(value) {
  if (value === null || value === undefined || String(value).trim() === '') {
    return { valid: true, value: null };
  }
  const n = parseInteger(value);
  if (n === null || n < 18 || n > 120) {
    return { valid: false, value: null };
  }
  return { valid: true, value: n };
}

export function isRestrictedHeader(headerName) {
  if (!headerName) return false;
  const normalized = String(headerName).trim().toLowerCase().replace(/[\s-]+/g, '_');
  return RESTRICTED_IMPORT_FIELDS.has(normalized) || RESTRICTED_IMPORT_FIELDS.has(String(headerName).trim().toLowerCase());
}

export function buildSourceRecordKey({ epicNumber, district, partNumber, serialNumber, fullName, relativeFullName, houseNumber }) {
  if (epicNumber) {
    return `EPIC:${epicNumber}`;
  }
  const canonical = [
    (district || '').trim().toLowerCase(),
    partNumber ?? '',
    serialNumber ?? '',
    (fullName || '').trim().toLowerCase(),
    (relativeFullName || '').trim().toLowerCase(),
    (houseNumber || '').trim().toLowerCase(),
  ].join('|');
  const hash = crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 24);
  return `SYN:${hash}`;
}

export function escapeCsvCell(val) {
  if (val === null || val === undefined) return '';
  let str = String(val);
  // Guard against spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str) && !/^\+\d[\d\s()-]{6,}$/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    str = `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
