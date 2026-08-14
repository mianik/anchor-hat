-- Password reset tokens. Separate from refresh_tokens (001_init.sql) — different lifetime,
-- different invalidation rules (single-use, short-lived), and mixing the two would make both
-- harder to reason about.

CREATE TABLE password_reset_tokens (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash BYTEA       NOT NULL,       -- SHA-256 of the opaque token; raw token only ever leaves via email
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_prt_hash UNIQUE (token_hash)
);
CREATE INDEX idx_prt_user ON password_reset_tokens (user_id, expires_at);
