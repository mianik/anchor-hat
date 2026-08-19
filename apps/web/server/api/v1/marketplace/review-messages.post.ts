/**
 * Reply in a review conversation — either side. The author asking "which of the two prices did
 * you mean?" is the case that made this necessary; before it, review was one-directional.
 *
 * A moderator's reply notifies the author's workspace. An author's reply doesn't notify anyone:
 * moderators work the queue rather than an inbox, and moderation.get.ts surfaces the reply
 * there via `lastAuthorReplyAt`.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const body = await readBody<{ type?: string; id?: number; body?: string }>(event);

  const type = parseSubjectType(body?.type);
  const id = parseId(String(body?.id ?? ''), `${type} id`);
  const text = requiredText(body?.body, 4000, 'A message');

  const subject = await loadReviewSubject(event, type, id);

  const message = await postReviewMessage({
    subject,
    body: text,
    fromModerator: subject.asModerator,
    senderUserId: session.userId,
  });

  if (subject.asModerator) {
    await notify({
      workspaceId: subject.workspaceId,
      type: 'review_message',
      title: `Message from the review team: ${subject.title}`,
      body: text,
      link: '/marketplace/mine',
    });
  }

  return message;
});
