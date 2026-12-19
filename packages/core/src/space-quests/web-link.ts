/** Matches MCP `safeWebLink` / `QUEST_TEXT_CAPS.url` so a stored link can be read back. */
export const QUEST_WEB_LINK_MAX = 500;

/** Blank or whitespace-only values become `null` before URL validation. */
export function blankToNull(value: unknown): unknown {
  return typeof value === 'string' && value.trim() === '' ? null : value;
}

/**
 * A plain http(s) link: parseable, no credentials, no control characters or
 * whitespace in the string, and a hostname so `https://` is refused.
 */
export function isSafeWebLink(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > QUEST_WEB_LINK_MAX) {
    return false;
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\s<>"'`\\]/.test(trimmed)) return false;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    if (url.username || url.password) return false;
    if (!url.hostname) return false;
    return true;
  } catch {
    return false;
  }
}
