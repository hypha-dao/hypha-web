/**
 * Safe URL for lead / logo images: same-origin path (not protocol-relative) or http(s) absolute.
 */
export function isSafeImageUrl(raw: string | null | undefined): boolean {
  if (raw == null) return false;
  const t = raw.trim();
  if (!t) return false;
  if (t.startsWith('/') && !t.startsWith('//')) return true;
  try {
    const u = new URL(t);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

const DEFAULT_SPACE_LEAD_PATH = '/placeholder/space-lead-image.webp';

/**
 * True when the space has a stored cover photo. The shared placeholder is
 * not an upload, so a brand theme can paint that empty banner instead.
 */
export function isUploadedSpaceLeadImage(
  src: string | null | undefined,
  defaultSrc?: string | null,
): boolean {
  const value = src?.trim() ?? '';
  if (!isSafeImageUrl(value)) return false;
  const fallback = defaultSrc?.trim() || DEFAULT_SPACE_LEAD_PATH;
  if (value === fallback) return false;
  const path = value.startsWith('/')
    ? value.split('?')[0] ?? ''
    : (() => {
        try {
          return new URL(value).pathname;
        } catch {
          return '';
        }
      })();
  return (
    path !== DEFAULT_SPACE_LEAD_PATH && !path.endsWith(DEFAULT_SPACE_LEAD_PATH)
  );
}

/** External link target: absolute http(s) only (no relative or protocol-relative URLs). */
export function isSafeExternalUrl(raw: string | null | undefined): boolean {
  if (raw == null) return false;
  const t = raw.trim();
  if (!t) return false;
  try {
    const u = new URL(t);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}
