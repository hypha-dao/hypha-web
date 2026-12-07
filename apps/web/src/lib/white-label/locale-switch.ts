import { EMBED_PREFIX } from './constants';
import { withClient, type WhiteLabelLinkContext } from './link';

function decoded(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * Browser URL of the page the visitor is on, in another language: the same
 * Space, section and detail path, the same query. Pure.
 *
 * - Host: `[/<locale>]/<rest>` becomes `/<next>/<rest>`. The language control
 *   stores the locale cookie, and the middleware stores it again when the path
 *   carries a locale, so a later visit to the host root keeps the choice.
 * - Frame: `/embed/<slug>[/<locale>]/<rest>` becomes
 *   `/embed/<slug>/<next>/<rest>`. The path carries the language for this
 *   page; the same cookie is stored so a later visit to `/embed/<slug>` (no
 *   locale) keeps it. The query keeps the selected client: the one the server
 *   chose, also when it came from the embedding page and not the URL, as
 *   in-frame links do.
 *
 * A leading segment counts as the locale only when it decodes to a supported
 * code (as the resolver does, so `%70t` is the locale `pt`, not a section).
 * Locale codes and section names are disjoint (tested), so nothing is eaten
 * by mistake. The URL fragment is dropped (it only marks a landing redirect).
 * The result never leaves the page's own origin.
 */
export function localeSwitchHref(
  ctx: WhiteLabelLinkContext,
  pathname: string,
  search: string,
  nextLocale: string,
  locales: readonly string[],
): string {
  search = withClient(ctx, search);
  const all = pathname.split('/').filter(Boolean);
  const prefix = ctx.mode === 'host' ? [] : all.slice(0, 2);
  if (ctx.mode !== 'host' && prefix[0] !== EMBED_PREFIX) {
    // Not a path of this delivery: the Space's own root in the frame (a bare
    // `/<locale>` would be the main app's home).
    return `/${EMBED_PREFIX}/${encodeURIComponent(
      ctx.spaceSlug,
    )}/${nextLocale}${search}`;
  }
  const rest = all.slice(prefix.length);
  if (rest[0] !== undefined && locales.includes(decoded(rest[0]))) rest.shift();
  return `/${[...prefix, nextLocale, ...rest].join('/')}${search}`;
}
