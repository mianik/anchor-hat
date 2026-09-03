import { randomInt, createHash, timingSafeEqual } from 'node:crypto';

const CODE_TTL_MINUTES = 15;
const MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_SECONDS = 60;

function hashCode(code: string): Buffer {
  return createHash('sha256').update(code).digest();
}

function verificationEmail(code: string) {
  return {
    subject: 'Your Anchor Hat verification code',
    html: `<p>Your verification code is <strong>${code}</strong>. It expires in ${CODE_TTL_MINUTES} minutes.</p>`,
    text: `Your verification code is ${code}. It expires in ${CODE_TTL_MINUTES} minutes.`,
  };
}

export async function sendVerificationCode(userId: string, email: string, name: string | null): Promise<void> {
  const pool = usePg();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await pool.query(
    `INSERT INTO email_verification_codes (user_id, code_hash, expires_at)
     VALUES ($1, $2, now() + interval '${CODE_TTL_MINUTES} minutes')`,
    [userId, hashCode(code)],
  );
  const { subject, html, text } = verificationEmail(code);
  await useMailTransport().send({ to: email, toName: name, subject, html, text });
}

/** 60s between sends — cheap enough to matter once someone starts hammering "resend". */
export async function canResendVerificationCode(userId: string): Promise<boolean> {
  const pool = usePg();
  const { rows: [row] } = await pool.query(
    `SELECT created_at FROM email_verification_codes WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [userId],
  );
  if (!row) return true;
  return Date.now() - new Date(row.created_at).getTime() > RESEND_COOLDOWN_SECONDS * 1000;
}

export type VerifyCodeResult =
  | { ok: true }
  | { ok: false; reason: 'invalid' | 'expired' | 'locked' };

export async function verifyCode(userId: string, code: string): Promise<VerifyCodeResult> {
  const pool = usePg();
  const { rows: [row] } = await pool.query(
    `SELECT id, code_hash, expires_at, attempts, used_at
       FROM email_verification_codes
      WHERE user_id = $1
      ORDER BY created_at DESC
      LIMIT 1`,
    [userId],
  );
  if (!row || row.used_at) return { ok: false, reason: 'invalid' };
  if (row.attempts >= MAX_ATTEMPTS) return { ok: false, reason: 'locked' };
  if (new Date(row.expires_at).getTime() < Date.now()) return { ok: false, reason: 'expired' };

  // Both operands are SHA-256 digests (fixed 32 bytes), so a length check never leaks anything
  // timing could exploit — safe to feed straight into timingSafeEqual.
  const match = timingSafeEqual(hashCode(code), row.code_hash as Buffer);
  if (!match) {
    await pool.query(`UPDATE email_verification_codes SET attempts = attempts + 1 WHERE id = $1`, [row.id]);
    return { ok: false, reason: 'invalid' };
  }

  await pool.query(`UPDATE email_verification_codes SET used_at = now() WHERE id = $1`, [row.id]);
  await pool.query(`UPDATE users SET email_verified_at = now() WHERE id = $1`, [userId]);
  return { ok: true };
}
