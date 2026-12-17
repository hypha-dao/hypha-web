/**
 * A channel slug (the `channels_slug_check` pattern, `CHANNEL_SLUG_PATTERN`) and an operation id
 * (`op_` + 26 base32 characters).
 */
const CHANNEL_SLUG = /^[a-z0-9][a-z0-9-]{1,62}$/;
const OPERATION_ID = /^op_[0-9a-hjkmnp-tv-z]{26}$/;

/** The approval page of an operation, or null when the parts are not well formed. */
export function approvalPagePath(
  channel: string,
  operationId: string,
): string | null {
  if (!CHANNEL_SLUG.test(channel) || !OPERATION_ID.test(operationId))
    return null;
  return `/auth/approve/${channel}/${operationId}`;
}

/** The login page that ends the wallet session first, then returns to the approval page. */
export function switchAccountPath(
  channel: string,
  operationId: string,
  lang?: string | null,
): string {
  const query = new URLSearchParams({
    next: approvalPagePath(channel, operationId) ?? '',
    switch: '1',
  });
  if (lang) query.set('lang', lang);
  return `/auth/login?${query.toString()}`;
}

/** Whether a login `next` is an approval page (the login page returns there after signing in). */
export function isApprovalPagePath(next: string): boolean {
  const m = /^\/auth\/approve\/([^/]+)\/([^/]+)$/.exec(next);
  return Boolean(m && approvalPagePath(m[1]!, m[2]!) === next);
}
