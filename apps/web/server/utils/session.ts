import { randomBytes, createHash } from 'node:crypto';
import type { H3Event } from 'h3';

/**
 * Session model: a short-lived JWT access token (stateless, 15m — see jwt.ts) plus an opaque
 * refresh token (30d) stored hashed in `refresh_tokens`, so it's revocable server-side, unlike
 * a self-contained JWT. Both live in httpOnly cookies; the client never touches either value
 * directly. Refresh tokens rotate on every use (old one revoked, new one issued) — a stolen
 * refresh token only has one shot before rotation invalidates it.
 */

const ACCESS_COOKIE = 'access_token';
const REFRESH_COOKIE = 'refresh_token';
const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface SessionUser {
  userId: string;
  email: string;
  name: string | null;
  workspaceId: string;
  workspaceName: string;
  emailVerified: boolean;
}

function cookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: maxAgeSeconds,
  };
}

function hashToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

export async function getPrimaryWorkspace(userId: string): Promise<{ id: string; name: string } | null> {
  const pool = usePg();
  const { rows: [row] } = await pool.query(
    `SELECT w.id, w.name
       FROM workspace_members wm
       JOIN workspaces w ON w.id = wm.workspace_id
      WHERE wm.user_id = $1
      ORDER BY wm.created_at ASC
      LIMIT 1`,
    [userId],
  );
  return row ? { id: row.id, name: row.name } : null;
}

async function issueRefreshToken(event: H3Event, userId: string): Promise<void> {
  const pool = usePg();
  const token = randomBytes(32).toString('hex');
  await pool.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, user_agent, expires_at)
     VALUES ($1, $2, $3, now() + interval '30 days')`,
    [userId, hashToken(token), getHeader(event, 'user-agent')?.slice(0, 255) ?? null],
  );
  setCookie(event, REFRESH_COOKIE, token, cookieOptions(REFRESH_TTL_MS / 1000));
}

/** Sign-up / login entry point — mints a fresh access token + a brand-new refresh token. */
export async function createSession(event: H3Event, user: SessionUser): Promise<void> {
  const accessToken = await signAccessToken({
    sub: user.userId,
    email: user.email,
    name: user.name,
    workspaceId: user.workspaceId,
    workspaceName: user.workspaceName,
    emailVerified: user.emailVerified,
  });
  setCookie(event, ACCESS_COOKIE, accessToken, cookieOptions(15 * 60));
  await issueRefreshToken(event, user.userId);
}

/** Consumes the refresh cookie, rotates it, and mints a new access token. Null if invalid/expired. */
async function refreshSession(event: H3Event): Promise<SessionUser | null> {
  const token = getCookie(event, REFRESH_COOKIE);
  if (!token) return null;

  const pool = usePg();
  const tokenHash = hashToken(token);
  const { rows: [row] } = await pool.query(
    `SELECT rt.user_id, u.email, u.name, u.email_verified_at
       FROM refresh_tokens rt
       JOIN users u ON u.id = rt.user_id
      WHERE rt.token_hash = $1
        AND rt.revoked_at IS NULL
        AND rt.expires_at > now()`,
    [tokenHash],
  );
  if (!row) {
    deleteCookie(event, REFRESH_COOKIE, { path: '/' });
    return null;
  }

  await pool.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1`, [tokenHash]);

  const workspace = await getPrimaryWorkspace(row.user_id);
  if (!workspace) return null; // shouldn't happen — signup always creates one

  const user: SessionUser = {
    userId: row.user_id,
    email: row.email,
    name: row.name,
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    emailVerified: Boolean(row.email_verified_at),
  };
  await createSession(event, user);
  return user;
}

/** The one function routes should call. Verifies the access token, falling back to a silent
 * refresh-token rotation if it's missing/expired — callers don't need to know which happened. */
export async function getSessionUser(event: H3Event): Promise<SessionUser | null> {
  const accessToken = getCookie(event, ACCESS_COOKIE);
  if (accessToken) {
    try {
      const payload = await verifyAccessToken(accessToken);
      return {
        userId: payload.sub,
        email: payload.email,
        name: payload.name,
        workspaceId: payload.workspaceId,
        workspaceName: payload.workspaceName,
        emailVerified: payload.emailVerified,
      };
    } catch {
      // expired or malformed — fall through to refresh
    }
  }
  return refreshSession(event);
}

export async function requireAuth(event: H3Event): Promise<SessionUser> {
  const user = await getSessionUser(event);
  if (!user) {
    throw createError({ statusCode: 401, statusMessage: 'Not authenticated' });
  }
  return user;
}

export async function endSession(event: H3Event): Promise<void> {
  const token = getCookie(event, REFRESH_COOKIE);
  if (token) {
    const pool = usePg();
    await pool.query(`UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1`, [hashToken(token)]);
  }
  deleteCookie(event, ACCESS_COOKIE, { path: '/' });
  deleteCookie(event, REFRESH_COOKIE, { path: '/' });
}

export async function revokeAllSessionsForUser(userId: string): Promise<void> {
  const pool = usePg();
  await pool.query(
    `UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId],
  );
}
