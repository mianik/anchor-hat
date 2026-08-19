/**
 * Site-wide settings (site_settings): navigation, footer, and the home page's content, all
 * editable by a super admin from /content rather than hardcoded in a Vue file. One key per
 * concern — see db/migrations/012_site_settings.sql for the shape each key's `value` holds and
 * why this is a key/value store instead of a dedicated table per setting.
 */
import type { H3Event } from 'h3';

export const SETTINGS_KEYS = ['navigation', 'footer', 'home'] as const;
export type SettingsKey = typeof SETTINGS_KEYS[number];

export function isSettingsKey(value: unknown): value is SettingsKey {
  return SETTINGS_KEYS.includes(value as SettingsKey);
}

export function requireSettingsKey(event: H3Event): SettingsKey {
  const key = getRouterParam(event, 'key');
  if (!isSettingsKey(key)) {
    throw createError({ statusCode: 404, statusMessage: 'Unknown settings key.' });
  }
  return key;
}

/** Reads a setting's raw JSON value, or null if nothing has been saved for that key yet. */
export async function getSetting(key: SettingsKey): Promise<unknown | null> {
  const pool = usePg();
  const { rows: [row] } = await pool.query(`SELECT value FROM site_settings WHERE key = $1`, [key]);
  return row ? row.value : null;
}
