interface Body {
  code?: string;
}

const ERROR_MESSAGES: Record<'invalid' | 'expired' | 'locked', string> = {
  invalid: 'That code is incorrect.',
  expired: 'That code has expired — request a new one.',
  locked: 'Too many incorrect attempts — request a new code.',
};

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const body = await readBody<Body>(event);
  const code = (body.code ?? '').trim();
  if (!/^\d{6}$/.test(code)) {
    throw createError({ statusCode: 400, statusMessage: 'Enter the 6-digit code from your email.' });
  }

  const result = await verifyCode(session.userId, code);
  if (!result.ok) {
    throw createError({ statusCode: 400, statusMessage: ERROR_MESSAGES[result.reason] });
  }

  const { rows: [row] } = await usePg().query(
    `SELECT is_platform_admin FROM users WHERE id = $1`,
    [session.userId],
  );

  // Reissue the session: the access token minted at signup/login carries emailVerified:false and
  // is otherwise stateless for up to 15 minutes — without this, require-verified-email.ts would
  // keep rejecting requests until that token naturally expired despite the DB now saying verified.
  await createSession(event, { ...session, emailVerified: true });

  return {
    id: session.userId,
    email: session.email,
    name: session.name,
    workspaceId: session.workspaceId,
    workspaceName: session.workspaceName,
    isPlatformAdmin: Boolean(row?.is_platform_admin),
    emailVerified: true,
  };
});
