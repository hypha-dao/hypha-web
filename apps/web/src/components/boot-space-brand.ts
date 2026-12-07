/**
 * Last-known space mark for the opening splash. Written when a space layout
 * paints; read on the next visit so the frame can show the logo before fetch.
 */

export type BootSpaceBrand = {
  slug: string;
  title: string;
  logoUrl: string;
};

const STORAGE_KEY = 'hypha:boot-space-brand:v1';

function normalizeSlug(slug: string): string {
  return slug.trim().toLowerCase();
}

export function readBootSpaceBrand(slug: string): BootSpaceBrand | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BootSpaceBrand>;
    if (
      typeof parsed.slug !== 'string' ||
      typeof parsed.title !== 'string' ||
      typeof parsed.logoUrl !== 'string'
    ) {
      return null;
    }
    if (normalizeSlug(parsed.slug) !== normalizeSlug(slug)) return null;
    return {
      slug: parsed.slug,
      title: parsed.title,
      logoUrl: parsed.logoUrl,
    };
  } catch {
    return null;
  }
}

export function writeBootSpaceBrand(brand: BootSpaceBrand): void {
  if (typeof window === 'undefined') return;
  const slug = brand.slug.trim();
  const title = brand.title.trim();
  const logoUrl = brand.logoUrl.trim();
  if (!slug || !title || !logoUrl) return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ slug, title, logoUrl } satisfies BootSpaceBrand),
    );
  } catch {
    // Private mode / full storage — splash falls back to a fetch.
  }
}
