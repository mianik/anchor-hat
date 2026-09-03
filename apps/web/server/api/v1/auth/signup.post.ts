interface SignupBody {
  email?: string;
  password?: string;
  name?: string;
  workspaceName?: string;
}

function isValidEmail(email: string): boolean {
  // Deliberately loose — real validation is "does a confirmation email land," which needs
  // outreach's MailTransport (later build phase). This just rejects obvious junk.
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export default defineEventHandler(async (event) => {
  const body = await readBody<SignupBody>(event);
  const email = body.email?.trim().toLowerCase();
  const password = body.password ?? '';
  const name = body.name?.trim() || null;
  const workspaceName = body.workspaceName?.trim() || (name ? `${name}'s workspace` : 'My workspace');

  if (!email || !isValidEmail(email)) {
    throw createError({ statusCode: 400, statusMessage: 'Enter a valid email address.' });
  }
  if (password.length < 8) {
    throw createError({ statusCode: 400, statusMessage: 'Password must be at least 8 characters.' });
  }

  const pool = usePg();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: existing } = await client.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.length > 0) {
      throw createError({ statusCode: 409, statusMessage: 'An account with that email already exists.' });
    }

    const passwordHash = await hashPassword(password);
    const { rows: [user] } = await client.query(
      `INSERT INTO users (email, password_hash, name) VALUES ($1, $2, $3) RETURNING id, email, name`,
      [email, passwordHash, name],
    );

    const slug = `${workspaceName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'workspace'}-${user.id}`;
    const { rows: [workspace] } = await client.query(
      `INSERT INTO workspaces (name, slug, credit_period_start) VALUES ($1, $2, date_trunc('month', now()))
       RETURNING id, name`,
      [workspaceName, slug],
    );

    await client.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [workspace.id, user.id],
    );

    await client.query('COMMIT');

    await createSession(event, {
      userId: user.id,
      email: user.email,
      name: user.name,
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      emailVerified: false,
    });

    // Best-effort: a transient send failure shouldn't undo account creation — the verify-email
    // page has its own "resend" action for exactly this case.
    try {
      await sendVerificationCode(user.id, user.email, user.name);
    } catch (err) {
      console.error(JSON.stringify({ evt: 'signup_verification_email_failed', userId: user.id, error: String(err) }));
    }

    setResponseStatus(event, 201);
    // Always a regular (marketplace-only) user — is_platform_admin is granted by hand, never
    // by signing up. Sent explicitly so the client isn't guessing from an absent field.
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      workspaceId: workspace.id,
      workspaceName: workspace.name,
      isPlatformAdmin: false,
      emailVerified: false,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});
