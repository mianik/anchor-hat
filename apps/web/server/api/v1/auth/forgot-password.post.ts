import { randomBytes, createHash } from 'node:crypto';

interface Body {
  email?: string;
}

/**
 * Sends via server/utils/mail.ts (Brevo, or a console-log fallback with no API key configured).
 * devResetUrl stays in the non-production response regardless — useful for testing without
 * having to read server logs or a real inbox.
 */
export default defineEventHandler(async (event) => {
  const body = await readBody<Body>(event);
  const email = body.email?.trim().toLowerCase();

  // Always return the same success response whether or not the email exists — otherwise this
  // endpoint becomes a way to enumerate registered users.
  const genericResponse = { ok: true, message: 'If that email has an account, a reset link has been sent.' };
  if (!email) return genericResponse;

  const pool = usePg();
  const { rows: [user] } = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
  if (!user) return genericResponse;

  const token = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(token).digest();
  await pool.query(
    `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + interval '1 hour')`,
    [user.id, tokenHash],
  );

  const appUrl = process.env.APP_URL || 'http://localhost:3000';
  const resetUrl = `${appUrl}/reset-password?token=${token}`;

  try {
    await useMailTransport().send({
      to: email,
      subject: 'Reset your Anchor Hat password',
      html: `<p>Click the link below to choose a new password. It expires in 1 hour.</p><p><a href="${resetUrl}">${resetUrl}</a></p>`,
      text: `Reset your password: ${resetUrl} (expires in 1 hour)`,
    });
  } catch (err) {
    // Swallow: the response is the same generic message either way (see genericResponse above),
    // so a send failure can't be distinguished from "no such user" by the caller.
    console.error(JSON.stringify({ evt: 'password_reset_email_failed', email, error: String(err) }));
  }

  if (process.env.NODE_ENV !== 'production') {
    return { ...genericResponse, devResetUrl: resetUrl };
  }
  return genericResponse;
});
