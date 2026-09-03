-- Signup email verification: a fresh account must confirm a 6-digit code sent to its inbox
-- before it can do anything else on the site (server/middleware/require-verified-email.ts is the
-- enforcement; this table is just the code's storage). Separate from password_reset_tokens
-- (002_password_resets.sql) — different shape (short numeric code vs. opaque URL token),
-- different consumer (the signed-in-but-unverified user themselves, not an anonymous link click).
--
-- One active code per user is enough — no uniqueness constraint needed. The verification check
-- always reads the most recent row for the user, so requesting a new code silently retires any
-- older one rather than needing an explicit invalidation step.

CREATE TABLE email_verification_codes (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash  BYTEA       NOT NULL,       -- SHA-256 of the 6-digit code; raw code only ever leaves via email
  expires_at TIMESTAMPTZ NOT NULL,
  -- Bounds brute force against a 6-digit space (1e6 possibilities) far better than hashing alone
  -- can — locked after a handful of misses, so guessing means waiting for (and paying for) a
  -- fresh send rather than free retries against one code.
  attempts   INT         NOT NULL DEFAULT 0,
  used_at    TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_evc_user ON email_verification_codes (user_id, created_at DESC);

-- This gate is new; accounts created before it existed never had a chance to verify anything.
-- Without this, every pre-existing user (including any hand-granted platform admin) would be
-- locked out of the whole site the next time this migration runs. The gate only binds going
-- forward, for accounts created by the signup flow that now sends a code.
UPDATE users SET email_verified_at = now() WHERE email_verified_at IS NULL;
