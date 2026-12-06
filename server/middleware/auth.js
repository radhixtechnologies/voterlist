import jwt from 'jsonwebtoken';
import { query } from '../db.js';
import { recordAuditLog } from './logger.js';

if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET must be configured in production.');
}

export const JWT_SECRET = process.env.JWT_SECRET || 'voter-portal-super-secure-secret-key-2025';
export const MOBILE_JWT_SECRET = process.env.MOBILE_JWT_SECRET || JWT_SECRET;

export function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ message: 'Authentication required. No token provided.' });
  }

  jwt.verify(token, JWT_SECRET, async (err, decoded) => {
    if (err) {
      return res.status(403).json({ message: 'Session expired or invalid token.' });
    }

    let user;
    try {
      user = await query.get(
        `SELECT id, login_id, email, mobile, name, role, status,
                managed_by_admin_id, assigned_district_id, assigned_constituency_id,
                must_change_password
         FROM users WHERE id = ?`,
        decoded.id
      );
    } catch (error) {
      return next(error);
    }

    if (!user) {
      return res.status(401).json({ message: 'User account not found.' });
    }

    if (user.status !== 'ACTIVE') {
      return res.status(403).json({ message: `Account is ${user.status.toLowerCase()}. Contact administrator.` });
    }

    // If token was issued for a mobile device session, verify session is still active
    if (decoded.session_uuid) {
      try {
        const session = await query.get(
          "SELECT id, status, expires_at FROM device_sessions WHERE session_uuid = ? AND user_id = ?",
          decoded.session_uuid,
          user.id
        );
        if (!session || session.status !== 'ACTIVE') {
          return res.status(401).json({ message: 'Mobile device session has been revoked or logged out.' });
        }
        req.deviceSession = session;
      } catch (sessionErr) {
        return next(sessionErr);
      }
    }

    req.user = user;
    next();
  });
}

export function requireRole(...allowedRoles) {
  return async (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required.' });
    }

    if (!allowedRoles.includes(req.user.role)) {
      await recordAuditLog({
        req,
        userId: req.user.id,
        userName: req.user.name,
        userRole: req.user.role,
        action: 'ACCESS_DENIED',
        targetType: 'ENDPOINT',
        targetId: req.originalUrl,
        result: 'DENIED',
        details: { requiredRole: allowedRoles, currentRole: req.user.role },
      });
      return res.status(403).json({
        message: 'Access denied: You do not have permission to access this resource.',
        requiredRole: allowedRoles,
        currentRole: req.user.role,
      });
    }

    next();
  };
}
