/**
 * Bearer-only auth for cron endpoints: `Authorization: Bearer $CRON_SECRET`.
 * No query-string form, which leaks the secret into proxy and Railway logs
 * (see api/cron/generate-article for the one legacy exception).
 */
export function cronAuthorised(request: Request): boolean {
  const expected = process.env.CRON_SECRET;
  // An unset secret must never mean "open to everyone".
  if (!expected) return false;
  const header = request.headers.get("authorization") ?? "";
  return header.toLowerCase().startsWith("bearer ") && header.slice(7) === expected;
}
