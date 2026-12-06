/**
 * Checks for the quest detail pages of the white-label tree. Pure, so they can
 * be tested without the pages.
 */

/**
 * The quest slug a detail URL names, or `null` when the page is not a served
 * quest detail: a segment that does not decode, an empty one, or `new` (the
 * create page, which is never a quest slug).
 */
export function servedQuestSlug(raw: string): string | null {
  let slug: string;
  try {
    slug = decodeURIComponent(raw).trim();
  } catch {
    return null;
  }
  return slug && slug !== 'new' ? slug : null;
}

/**
 * The tab a `[questTab]` segment names when it is served here, or `null` (the
 * 404). Overview is the bare detail URL; Settings (edit controls only) is not
 * served.
 */
export function servedQuestTab(raw: string): 'updates' | null {
  return raw === 'updates' ? 'updates' : null;
}
