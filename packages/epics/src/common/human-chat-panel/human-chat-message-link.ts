import { signalPath } from '@hypha-platform/core/client';

/**
 * In-app Human Chat deep links for the DHO space route (`/[lang]/dho/[slug]`).
 * Short form: `?msg=<matrixEventId>` when opened on the same space (current room).
 * Legacy: `?chat=<roomId>&msg=<eventId>` still supported for cross-room pointers.
 */

/** Match `/en/dho/my-space/...` — captures locale + space slug. */
const DHO_SPACE_PATH_RE = /^\/([^/]+)\/dho\/([^/]+)/;

export type HyphaChatMentionDeepLinkInput = {
  lang: string;
  spaceSlug: string;
  messageId: string;
  /** When set, opens the signal thread before scrolling to the message. */
  signalSlug?: string | null;
  /** Legacy cross-room pointer when no signal slug is available. */
  roomId?: string | null;
  origin?: string;
};

/**
 * Canonical deep link for mention push/email notifications.
 * Signal threads: the signal's own page with `?msg=<eventId>`.
 * Space chat: `?msg=<eventId>` (or `?chat=<roomId>&msg=` when room differs).
 */
export function buildHyphaChatMentionDeepLinkUrl({
  lang,
  spaceSlug,
  messageId,
  signalSlug,
  roomId,
  origin,
}: HyphaChatMentionDeepLinkInput): string {
  const signal = signalSlug?.trim();
  const chatRoom = roomId?.trim();
  const base = origin?.replace(/\/$/, '');
  if (signal) {
    const signalHref = signalPath(lang, spaceSlug, signal, { msg: messageId });
    return base ? `${base}${signalHref}` : signalHref;
  }
  const params = new URLSearchParams();
  if (chatRoom) params.set('chat', chatRoom);
  params.set('msg', messageId);
  const path = `/${lang}/dho/${spaceSlug}?${params.toString()}`;
  return base ? `${base}${path}` : path;
}

/**
 * Shareable link to highlight one chat message. Uses **short** query (`msg` only)
 * so copied URLs are smaller; HumanRightPanel resolves using the active space room.
 */
export function buildHyphaChatMessageUrl(
  pathname: string,
  _roomId: string,
  messageId: string,
  /** Signal whose thread holds the message: the link goes to its own page. */
  signalSlug?: string | null,
): string | null {
  const m = pathname.match(DHO_SPACE_PATH_RE);
  if (!m) return null;
  const lang = m[1];
  const slug = m[2];
  if (!lang || !slug) return null;
  const signal = signalSlug?.trim();
  if (signal) {
    const href = signalPath(lang, slug, signal, { msg: messageId });
    return typeof window === 'undefined'
      ? href
      : `${window.location.origin}${href}`;
  }
  const qs = `msg=${encodeURIComponent(messageId)}`;
  if (typeof window === 'undefined') {
    return `/${lang}/dho/${slug}?${qs}`;
  }
  return `${window.location.origin}/${lang}/dho/${slug}?${qs}`;
}

/** True for Hypha DHO URLs that point at a specific Matrix message (timeline deep link). */
export function isHyphaDhoChatMessageUrl(href: string): boolean {
  try {
    const u = new URL(href);
    const hostOk =
      u.hostname === 'localhost' ||
      u.hostname === 'hypha.earth' ||
      u.hostname.endsWith('.hypha.earth') ||
      (typeof window !== 'undefined' && u.origin === window.location.origin);
    if (!hostOk) return false;
    if (!/\/[^/]+\/dho\/[^/]+/.test(u.pathname)) return false;
    return u.searchParams.has('msg');
  } catch {
    return false;
  }
}

/** Add, update, or remove the `signal` query param on the current DHO path. */
export function setSignalSearchParam(
  pathname: string,
  searchParams: URLSearchParams | string,
  signalSlug: string | null | undefined,
): string {
  const next = new URLSearchParams(
    typeof searchParams === 'string' ? searchParams : searchParams.toString(),
  );
  const slug = signalSlug?.trim();
  if (slug) {
    next.set('signal', slug);
  } else {
    next.delete('signal');
  }
  const qs = next.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

/** Space slug from a Hypha DHO URL path (`/en/dho/treespace/...` → `treespace`). */
export function hyphaDhoSlugFromUrl(href: string): string | null {
  try {
    const u = new URL(href);
    const m = u.pathname.match(/\/[^/]+\/dho\/([^/]+)/);
    return m?.[1] ?? null;
  } catch {
    return null;
  }
}

/** Short label after `#` for Discord-style link preview (space slug from URL). */
export function chatLinkChannelLabelFromPathname(
  pathname: string,
): string | null {
  const m = pathname.match(/^\/[^/]+\/dho\/([^/]+)/);
  return m?.[1] ?? null;
}
