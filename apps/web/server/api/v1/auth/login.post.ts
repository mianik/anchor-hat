interface LoginBody {
  email?: string;
  password?: string;
}

export default defineEventHandler(async (event) => {
  const body = await readBody<LoginBody>(event);
  const email = body.email?.trim().toLowerCase();
  const password = body.password ?? '';

  // One message for "no such user" and "wrong password" — don't tell an attacker which half
  // of the credential pair was wrong.
  const invalid = () => createError({ statusCode: 401, statusMessage: 'Invalid email or password.' });
  if (!email || !password) throw invalid();

  const pool = usePg();
  const { rows: [user] } = await pool.query(
    `SELECT id, email, name, password_hash, status, is_platform_admin, email_verified_at FROM users WHERE email = $1`,
    [email],
  );
  if (!user || !user.password_hash || user.status !== 'active') throw invalid();

  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) throw invalid();

  const workspace = await getPrimaryWorkspace(user.id);
  if (!workspace) throw invalid(); // orphaned account — shouldn't happen, signup always creates one

  await pool.query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [user.id]);

  const emailVerified = Boolean(user.email_verified_at);
  await createSession(event, {
    userId: user.id,
    email: user.email,
    name: user.name,
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    emailVerified,
  });

  // isPlatformAdmin ships with the login response, not just /auth/me: the route middleware
  // decides where to land the user the moment login resolves, and a super admin who arrived
  // with an undefined flag would get bounced to the marketplace until the next page load.
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    isPlatformAdmin: Boolean(user.is_platform_admin),
    emailVerified,
  };
});
