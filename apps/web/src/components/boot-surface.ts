/**
 * Which splash the opening frame should paint. Driven by the URL only —
 * root keeps the Hypha mark; a space route uses that space's mark.
 */

export type BootSurface = { kind: 'root' } | { kind: 'space'; slug: string };

/** `/en/dho/hypha-energy/...` → space. Everything else → root. */
export function resolveBootSurface(pathname: string): BootSurface {
  const match = pathname.match(/\/dho\/([^/]+)/);
  const slug = match?.[1]?.trim();
  if (!slug) return { kind: 'root' };
  return { kind: 'space', slug };
}
