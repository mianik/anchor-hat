-- Moderation becomes a conversation, and members get told when something happens.
--
-- Before this, review was one-shot: approve, or reject with a single `review_note`. That works
-- for "this breaks a rule" and badly for "this is nearly there, but the price field says one
-- thing and the description another" — the author had no way to answer, and every issue however
-- small was stamped 'rejected'.

-- ---------------------------------------------------------------------------
-- A third verdict: changes requested
-- ---------------------------------------------------------------------------

-- 'rejected' stays the hard no. 'changes_requested' is the open case: still off the board, but
-- in an active conversation the author is expected to answer and resubmit from.
ALTER TABLE marketplace_listings DROP CONSTRAINT IF EXISTS marketplace_listings_status_check;
ALTER TABLE marketplace_listings
  ADD CONSTRAINT marketplace_listings_status_check
  CHECK (status IN ('pending', 'approved', 'rejected', 'paused', 'changes_requested'));

ALTER TABLE marketplace_requests DROP CONSTRAINT IF EXISTS marketplace_requests_status_check;
ALTER TABLE marketplace_requests
  ADD CONSTRAINT marketplace_requests_status_check
  CHECK (status IN ('pending', 'approved', 'rejected', 'closed', 'changes_requested'));

-- ---------------------------------------------------------------------------
-- Review conversation
-- ---------------------------------------------------------------------------

-- Deliberately NOT marketplace_threads. That table models a negotiation between two member
-- workspaces — `ck_mt_two_sides` structurally requires them to differ — and a moderator is a
-- platform role with no workspace standing in the conversation. Reusing it would also break the
-- rule in 010_marketplace.sql's header that a moderator approves public content and still cannot
-- read a member thread. So review talk gets its own channel, readable only by the author's
-- workspace and platform admins (enforced in apps/web/server/utils/review.ts).
--
-- subject_id is polymorphic over listings/requests for the same reason marketplace_threads is:
-- one conversation shape, two subject tables. Validated in the API before a row is written.
CREATE TABLE marketplace_review_messages (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  subject_type   VARCHAR(12) NOT NULL CHECK (subject_type IN ('listing', 'request')),
  subject_id     BIGINT      NOT NULL,

  -- Which side wrote it. A boolean rather than deriving it from the sender's workspace: a
  -- platform admin *also* owns a workspace, and could plausibly be reviewing their own
  -- submission, so "who sent it" and "in what capacity" are genuinely different questions.
  from_moderator BOOLEAN     NOT NULL,
  sender_user_id BIGINT      NULL REFERENCES users(id) ON DELETE SET NULL,

  body           TEXT        NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_mrm_subject ON marketplace_review_messages (subject_type, subject_id, created_at);

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------

-- Workspace-scoped, not user-scoped: the marketplace credits and addresses workspaces
-- everywhere else (listings, threads, profiles), so "your listing was approved" belongs to the
-- workspace that posted it, and any of its members should see it.
--
-- In-app only for now. Email is a later addition — when a MailTransport exists, a sender reads
-- from this same table rather than needing a second write path at every call site.
CREATE TABLE notifications (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id  BIGINT       NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,

  -- Free-ish text rather than an enum: notification kinds accumulate fast, and a new one
  -- shouldn't need a migration. The UI maps known types to an icon and falls back gracefully.
  type          VARCHAR(40)  NOT NULL,
  title         VARCHAR(200) NOT NULL,
  body          VARCHAR(500) NULL,
  -- Where clicking it should go, resolved at write time so rendering stays a plain list.
  link          TEXT         NULL,

  read_at       TIMESTAMPTZ  NULL,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- The hot query is "my unread, newest first"; the partial index keeps the badge count cheap as
-- read rows accumulate.
CREATE INDEX idx_notifications_feed   ON notifications (workspace_id, created_at DESC);
CREATE INDEX idx_notifications_unread ON notifications (workspace_id) WHERE read_at IS NULL;
