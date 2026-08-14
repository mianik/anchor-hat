import { randomBytes, createHash } from 'node:crypto';

interface Body {
  email?: string;
}

/**
 * No email transport exists yet — sending real mail is outreach's job (build order phase 6,
 * behind a MailTransport interface per ARCHITECTURE.md §7). Until then this logs the reset
 * link server-side, and in non-production also returns it in the response so the flow is
 * actually testable end to end. Both of those go away the moment MailTransport lands —
 * this is a placeholder, not a design decision.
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
  console.log(JSON.stringify({ evt: 'password_reset_requested', email, resetUrl }));

  if (process.env.NODE_ENV !== 'production') {
    return { ...genericResponse, devResetUrl: resetUrl };
  }
  return genericResponse;
});
