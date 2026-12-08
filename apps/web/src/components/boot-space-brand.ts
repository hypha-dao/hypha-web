/**
 * Last-known space mark for the opening splash. Written when a space layout
 * paints; read on the next visit so the frame can show the logo before fetch.
 *
 * Never treat the legacy Hypha placeholder SVG as a real space mark — that
 * was the one-frame flash on cold space opens.
 */

export type BootSpaceBrand = {
  slug: string;
  title: string;
  /** Real space logo only. Empty when the space still uses the platform default. */
  logoUrl: string;
};

const STORAGE_KEY = 'hypha:boot-space-brand:v1';

/** Legacy platform glyph — must never paint on the space splash. */
export const LEGACY_SPACE_AVATAR_PATH = '/placeholder/space-avatar-image.svg';

export function isLegacySpaceAvatarUrl(
  url: string | null | undefined,
): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  return (
    trimmed === LEGACY_SPACE_AVATAR_PATH ||
    trimmed.endsWith(LEGACY_SPACE_AVATAR_PATH)
  );
}

/** Logo safe to show on the splash, or null → loader until dismiss. */
export function bootSpaceLogoForSplash(
  url: string | null | undefined,
): string | null {
  if (isLegacySpaceAvatarUrl(url)) return null;
  return url!.trim();
}

function normalizeSlug(slug: string): string {
  return slug.trim().toLowerCase();
}

/** Humanize a slug for the splash before the real title arrives. */
export function bootSpaceDisplayName(
  title: string | null | undefined,
  slug: string,
): string {
  const fromTitle = title?.trim();
  if (fromTitle) return fromTitle;
  return slug
    .trim()
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function readBootSpaceBrand(slug: string): BootSpaceBrand | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BootSpaceBrand>;
    if (typeof parsed.slug !== 'string' || typeof parsed.title !== 'string') {
      return null;
    }
    if (normalizeSlug(parsed.slug) !== normalizeSlug(slug)) return null;
    const logoUrl =
      typeof parsed.logoUrl === 'string'
        ? bootSpaceLogoForSplash(parsed.logoUrl) ?? ''
        : '';
    return {
      slug: parsed.slug,
      title: parsed.title,
      logoUrl,
    };
  } catch {
    return null;
  }
}

export function writeBootSpaceBrand(brand: BootSpaceBrand): void {
  if (typeof window === 'undefined') return;
  const slug = brand.slug.trim();
  const title = brand.title.trim();
  if (!slug || !title) return;
  const logoUrl = bootSpaceLogoForSplash(brand.logoUrl) ?? '';
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ slug, title, logoUrl } satisfies BootSpaceBrand),
    );
  } catch {
    // Private mode / full storage — splash falls back to a fetch.
  }
}
