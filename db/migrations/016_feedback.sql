-- Site-wide feedback: the little "Feedback" button that sits on every page (marketing home,
-- auth pages, the marketplace app and the internal tool) writes here, and the super admin reads
-- it from the Feedback section of /dashboard.
--
-- **Deliberately not a tenant-scoped table.** Everywhere else a missing workspace_id predicate
-- is a broken feature (001_init.sql's conventions); here the row belongs to the *platform*, not
-- to the workspace that happened to send it. A signed-out visitor on the home page has no
-- workspace at all, and the only reader is a platform admin who reads all of it — so
-- workspace_id/user_id are provenance columns (like the marketplace's, 010_marketplace.sql),
-- nullable, and ON DELETE SET NULL rather than CASCADE: a closed account's bug report is still
-- a bug report, and losing it would quietly erase the reason a fix exists.

CREATE TABLE feedback (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

  -- Who sent it, when we know. NULL for a signed-out visitor.
  workspace_id BIGINT       NULL REFERENCES workspaces(id) ON DELETE SET NULL,
  user_id      BIGINT       NULL REFERENCES users(id) ON DELETE SET NULL,
  -- Only collected from signed-out senders, and only if they volunteer it — a signed-in
  -- sender's address is reachable through user_id and copying it here would just go stale.
  email        VARCHAR(255) NULL,

  message      TEXT         NOT NULL,
  -- The page they were on when they hit the button. Half the value of a "this is broken"
  -- report is knowing where "this" was, and asking the sender to describe it never works.
  page_path    VARCHAR(500) NULL,
  user_agent   VARCHAR(255) NULL,

  -- Sole purpose is the per-sender submit throttle in
  -- apps/web/server/api/v1/feedback/index.post.ts — the endpoint is open to signed-out callers,
  -- so it needs *some* handle on "the same sender". Hashed rather than stored raw: the throttle
  -- only ever compares equality, and it never needs to be read back as an address.
  ip_hash      BYTEA        NULL,

  -- The admin's triage state. VARCHAR(32), not sized to the longest current value — widening a
  -- CHECK list without widening the column is the trap 015_widen_status_columns.sql documents,
  -- and VARCHAR(n) has no storage cost for the unused length.
  status       VARCHAR(32)  NOT NULL DEFAULT 'new'
                 CHECK (status IN ('new','reviewed','resolved')),
  reviewed_by  BIGINT       NULL REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at  TIMESTAMPTZ  NULL,

  created_at   TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- The dashboard section reads newest-first, either everything or one status at a time.
CREATE INDEX idx_feedback_feed ON feedback (created_at DESC);
-- The unread badge and the default view both want only the untriaged rows; partial so the
-- count stays cheap as handled feedback accumulates.
CREATE INDEX idx_feedback_new ON feedback (created_at DESC) WHERE status = 'new';
-- Throttle lookup: "how many did this sender submit in the last few minutes".
CREATE INDEX idx_feedback_throttle ON feedback (ip_hash, created_at DESC);
