/** Admin read of one settings key (raw value, for populating an edit form). */
export default defineEventHandler(async (event) => {
  await requireAuth(event);
  const key = requireSettingsKey(event);
  const value = await getSetting(key);
  return { key, value };
});
