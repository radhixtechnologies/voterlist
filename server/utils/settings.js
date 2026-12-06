import { query } from '../db.js';

export async function getPortalSettingsMap() {
  const rows = await query.all('SELECT key, value FROM portal_settings');
  const map = {};
  for (const row of rows) {
    map[row.key] = row.value;
  }
  return map;
}

export async function getPortalSetting(key, fallback = null) {
  const row = await query.get('SELECT value FROM portal_settings WHERE key = ?', key);
  return row ? row.value : fallback;
}
