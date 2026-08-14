import { createHash } from 'node:crypto';

interface Body {
  token?: string;
  password?: string;
}

export default defineEventHandler(async (event) => {
  const body = await readBody<Body>(event);
  const token = body.token;
  const password = body.password ?? '';

  if (!token) {
    throw createError({ statusCode: 400, statusMessage: 'Missing reset token.' });
  }
  if (password.length < 8) {
    throw createError({ statusCode: 400, statusMessage: 'Password must be at least 8 characters.' });
  }

  const pool = usePg();
  const tokenHash = createHash('sha256').update(token).digest();

  const { rows: [row] } = await pool.query(
    `SELECT id, user_id FROM password_reset_tokens
      WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()`,
    [tokenHash],
  );
  if (!row) {
    throw createError({ statusCode: 400, statusMessage: 'This reset link is invalid or has expired.' });
  }

  const passwordHash = await hashPassword(password);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [passwordHash, row.user_id]);
    await client.query('UPDATE password_reset_tokens SET used_at = now() WHERE id = $1', [row.id]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  // A password reset means "assume the old password was compromised" — kill every existing
  // session, not just the one making this request.
  await revokeAllSessionsForUser(row.user_id);

  return { ok: true };
});
