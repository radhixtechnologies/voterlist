import crypto from 'node:crypto';
import { query } from '../db.js';

const SENSITIVE_KEYS = new Set([
  'password',
  'password_hash',
  'currentPassword',
  'newPassword',
  'temp_password',
  'token',
  'refreshToken',
  'refresh_token',
  'refresh_token_hash',
  'authorization',
  'secret',
  'religion',
  'caste',
  'statusColor',
  'hasVoteCasted',
]);

function sanitizeMetadata(value, depth = 0) {
  if (depth > 3 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map(item => sanitizeMetadata(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEYS.has(k) || SENSITIVE_KEYS.has(k.toLowerCase())) continue;
      out[k] = sanitizeMetadata(v, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string' && value.length > 500) {
    return `${value.slice(0, 500)}...`;
  }
  return value;
}

export function requestIdMiddleware(req, res, next) {
  const incoming = req.headers['x-request-id'];
  const cleanIncoming =
    typeof incoming === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming.trim())
      ? incoming.trim()
      : null;
  req.requestId = cleanIncoming || crypto.randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
}

export async function recordAuditLog({
  req,
  userId,
  userName,
  userRole,
  action,
  targetType,
  targetId,
  details,
  result = 'SUCCESS',
  requestId = null,
}) {
  try {
    const ip = req
      ? String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1').split(',')[0].trim()
      : 'system';
    const resolvedRequestId = requestId || req?.requestId || crypto.randomUUID();

    let detailsString = '';
    if (typeof details === 'object' && details !== null) {
      detailsString = JSON.stringify(sanitizeMetadata(details));
    } else if (typeof details === 'string') {
      detailsString = details.slice(0, 2000);
    }

    await query.run(
      `INSERT INTO audit_logs (user_id, user_name, user_role, action, target_type, target_id, details, ip_address, request_id, result)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      userId || null,
      userName || 'System',
      userRole || 'SYSTEM',
      action,
      targetType || null,
      targetId !== undefined && targetId !== null ? String(targetId) : null,
      detailsString,
      ip,
      resolvedRequestId,
      result
    );
  } catch (err) {
    console.error('Failed to write audit log:', err.message);
  }
}
