export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  if (session.emailVerified) {
    return { ok: true };
  }
  if (!(await canResendVerificationCode(session.userId))) {
    throw createError({ statusCode: 429, statusMessage: 'Please wait a minute before requesting another code.' });
  }
  await sendVerificationCode(session.userId, session.email, session.name);
  return { ok: true };
});
