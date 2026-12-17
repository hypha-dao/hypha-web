import {
  API_PREFIX,
  EMBED_PREFIX,
  INTERNAL_PREFIX,
  WL_SECTIONS,
} from './constants';
import { isTabVisible, landingTab } from './tabs';
import {
  apiAllowlistFor,
  isApiReadAllowed,
  isApiPostReadAllowed,
  isApiGetOnlyAllowed,
  isApiAgentReplyAllowed,
  isApiCallAllowed,
  isApiCallRecordingAllowed,
  isApiUploadAllowed,
  isApiWriteAllowed,
} from './api-allowlist';
import { isValidSlug, normaliseFramingOrigin, normaliseHost } from './config';
import type {
  ResolveDecision,
  Tab,
  ResolveOptions,
  WhiteLabelClientRecord,
  WhiteLabelConfig,
  WhiteLabelHostClientRecord,
  WhiteLabelHostRecord,
} from './types';

/**
 * Splits a request pathname into decoded segments, or null when the path is
 * malformed: empty inner segments (`//`), dot segments, encoded separators,
 * control characters, bad percent-encoding.
 */
export function splitPath(path: string): string[] | null {
  if (!path.startsWith('/')) return null;
  const parts = path.slice(1).split('/');
  // A single trailing slash is fine (`/embed/x/`); any other empty segment is not.
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  const segments: string[] = [];
  for (const part of parts) {
    if (part === '') return null;
    let decoded: string;
    try {
      decoded = decodeURIComponent(part);
    } catch {
      return null;
    }
    if (decoded === '' || decoded === '.' || decoded === '..') return null;
    // eslint-disable-next-line no-control-regex
    if (/[/\\\u0000-\u001f\u007f]/.test(decoded)) return null;
    segments.push(decoded);
  }
  return segments;
}

/** Language subtags that map onto a supported locale code. */
const LANGUAGE_ALIASES: Record<string, string> = { nb: 'no', nn: 'no' };

/**
 * Best supported locale for an `Accept-Language` header, or null. Honours
 * q-values and primary subtags (`pt-BR` -> `pt`); ignores `*` and `q=0`.
 */
export function negotiateLocale(
  acceptLanguage: string | null | undefined,
  locales: readonly string[],
): string | null {
  if (!acceptLanguage) return null;
  const ranked = acceptLanguage
    .split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';');
      const q = params
        .map((p) => p.trim())
        .find((p) => p.toLowerCase().startsWith('q='));
      const weight = q ? Number(q.slice(2)) : 1;
      return { tag: tag.trim().toLowerCase(), weight, index };
    })
    .filter(
      (entry) =>
        entry.tag !== '' &&
        entry.tag !== '*' &&
        Number.isFinite(entry.weight) &&
        entry.weight > 0,
    )
    .sort((a, b) => b.weight - a.weight || a.index - b.index);
  for (const { tag } of ranked) {
    const primary = tag.split('-')[0] ?? '';
    const candidate = LANGUAGE_ALIASES[primary] ?? primary;
    if (locales.includes(tag)) return tag;
    if (locales.includes(candidate)) return candidate;
  }
  return null;
}

/** A saved language, when the cookie names one of the supported locales. */
function savedLocale(options: ResolveOptions): string | null {
  const cookie = options.localeCookie;
  if (cookie && options.locales.includes(cookie)) return cookie;
  return null;
}

/**
 * Locale for a request that is not served (the white-label 404 page): the
 * locale segment when present (after the slug under `/embed`, first on a
 * mapped host), else the saved language, else the browser language.
 */
export function localeForPath(
  path: string,
  options: ResolveOptions,
  hostMode = false,
): string {
  const segments = splitPath(path);
  const candidate = segments?.[hostMode ? 0 : 2];
  if (candidate !== undefined && options.locales.includes(candidate)) {
    return candidate;
  }
  return (
    savedLocale(options) ??
    negotiateLocale(options.acceptLanguage, options.locales) ??
    options.defaultLocale
  );
}

/**
 * A read-only delivery (a host without login, the frame) serves pages for GET
 * and HEAD only. Any other method on a page path is refused: Server Actions
 * are POSTs to a page URL (with a `Next-Action` header, or, from a form
 * without JavaScript, only a body field), and a page accepts no other POST.
 */
function isReadMethod(method: string | undefined): boolean {
  const upper = (method ?? 'GET').toUpperCase();
  return upper === 'GET' || upper === 'HEAD';
}

/**
 * Best guess of the client from the `Referer` of a frame's first load: the
 * embedding page's origin. Only a single client listing that origin for this
 * Space counts (two listing it is ambiguous). Nothing here is trusted: a
 * forged value can only pick a client that approves this Space, which changes
 * presentation settings, and the browser still enforces `frame-ancestors`.
 */
export function clientFromReferer(
  approving: readonly WhiteLabelClientRecord[],
  slug: string,
  referer: string | null | undefined,
): WhiteLabelClientRecord | null {
  if (!referer) return null;
  let origin: string | null;
  try {
    origin = normaliseFramingOrigin(new URL(referer).origin);
  } catch {
    return null;
  }
  if (origin === null) return null;
  const matches = approving.filter((client) =>
    client.spaces.some(
      (space) => space.slug === slug && space.framingOrigins.includes(origin),
    ),
  );
  return matches.length === 1 ? matches[0] ?? null : null;
}

/**
 * A path under the Space (segments after the locale) whose first segment is a
 * section of a tab the client does not show. One check for pages, overlays,
 * details and create pages: they all live under their tab's URL. Answered with
 * the same white-label 404 as an unknown path (the response does not say that
 * the tab exists).
 */
function isTabHidden(
  tabs: readonly Tab[] | undefined,
  rest: readonly string[],
): boolean {
  const [first] = rest;
  return (
    first !== undefined &&
    (WL_SECTIONS as readonly string[]).includes(first) &&
    !isTabVisible(tabs, first)
  );
}

/** True when `host` is one of the mapped hosts (host delivery). */
export function isMappedHost(
  config: WhiteLabelConfig,
  host: string | null | undefined,
): boolean {
  const requestHost = normaliseHost(host);
  return (
    requestHost !== null &&
    findMappedHost(config.hostClients, requestHost) !== null
  );
}

/**
 * Main-app host check. A local dev host matches by hostname, whatever its port
 * (`localhost:3000`); any other host must match exactly.
 */
function isMainHost(config: WhiteLabelConfig, requestHost: string): boolean {
  if (config.mainHosts.includes(requestHost)) return true;
  const hostname = requestHost.replace(/:[0-9]+$/, '');
  return (
    (hostname === 'localhost' || hostname === '127.0.0.1') &&
    config.mainHosts.includes(hostname)
  );
}

/** Decoded, lower-cased first path segment. */
function firstSegment(path: string): string {
  let first = path.split('/')[1] ?? '';
  try {
    first = decodeURIComponent(first);
  } catch {
    /* keep raw; compared as-is by the callers */
  }
  return first.toLowerCase();
}

function findMappedHost(
  clients: readonly WhiteLabelHostClientRecord[],
  host: string,
): { client: WhiteLabelHostClientRecord; record: WhiteLabelHostRecord } | null {
  for (const client of clients) {
    const record = client.hosts.find((h) => h.host === host);
    if (record) return { client, record };
  }
  return null;
}

/**
 * Host delivery: a mapped host serves one Space at its root. `/<section>` and
 * `/<locale>/<section>` are rewritten to the internal `/wl/<slug>/<locale>/...`
 * tree the iframe delivery uses. The first segment is a locale or a section,
 * never a Space slug, and the two sets are disjoint (tested), so it is
 * unambiguous. Locale: path, then the saved language, then
 * `Accept-Language`, then the default.
 */
function resolveMappedHost(
  client: WhiteLabelHostClientRecord,
  record: WhiteLabelHostRecord,
  path: string,
  options: ResolveOptions,
): ResolveDecision {
  const first = firstSegment(path);
  if (first === INTERNAL_PREFIX) {
    return { kind: 'not-found', reason: 'internal-prefix' };
  }
  const segments = splitPath(path);
  // Agent replies are a paid model call: on only where the client turned them
  // on, and only for a host with login (signed-in visitors).
  const agentReplies =
    Boolean(record.authConfig) && client.agentReplies === true;
  // Calls use media servers and send notifications: on only where the client
  // turned them on, and only for a host with login.
  const calls = Boolean(record.authConfig) && client.calls === true;
  // Recording is part of a call: its switch does nothing without `calls`.
  const callRecording = calls && client.callRecording === true;
  if (first === API_PREFIX) {
    if (!segments) return { kind: 'not-found', reason: 'malformed-path' };
    if (
      isApiAgentReplyAllowed(
        options.method,
        segments,
        Boolean(record.authConfig),
        agentReplies,
      )
    ) {
      return {
        kind: 'api-allow',
        spaceSlug: record.spaceSlug,
        agentReplies: true,
      };
    }
    if (
      isApiCallAllowed(
        options.method,
        segments,
        Boolean(record.authConfig),
        calls,
      )
    ) {
      return { kind: 'api-allow', spaceSlug: record.spaceSlug, calls: true };
    }
    if (
      isApiCallRecordingAllowed(
        options.method,
        segments,
        Boolean(record.authConfig),
        calls,
        callRecording,
      )
    ) {
      return {
        kind: 'api-allow',
        spaceSlug: record.spaceSlug,
        calls: true,
        callRecording: true,
      };
    }
    // Login is an option of the registration: derived from authConfig, so the
    // signed-in reads exist only on a host that has it.
    const allowlist = apiAllowlistFor(Boolean(record.authConfig));
    return isApiReadAllowed(
      options.method,
      segments,
      record.spaceSlug,
      allowlist,
    ) ||
      isApiUploadAllowed(
        options.method,
        segments,
        Boolean(record.authConfig),
      ) ||
      isApiPostReadAllowed(
        options.method,
        segments,
        Boolean(record.authConfig),
      ) ||
      isApiGetOnlyAllowed(
        options.method,
        segments,
        Boolean(record.authConfig),
      ) ||
      isApiWriteAllowed(
        options.method,
        segments,
        record.spaceSlug,
        Boolean(record.authConfig),
        client.createActions,
      )
      ? { kind: 'api-allow', spaceSlug: record.spaceSlug }
      : { kind: 'not-found', reason: 'api-not-allowed' };
  }
  // The iframe delivery lives on the main host only.
  if (first === EMBED_PREFIX) {
    return { kind: 'not-found', reason: 'embed-not-served' };
  }
  if (!segments) return { kind: 'not-found', reason: 'malformed-path' };
  // No login on this host: no write, so nothing but a read reaches a page.
  if (!record.authConfig && !isReadMethod(options.method)) {
    return { kind: 'not-found', reason: 'method-not-allowed' };
  }

  const rest = [...segments];
  let locale: string | null = null;
  let localeFromPath = false;
  const candidate = rest[0];
  if (candidate !== undefined && options.locales.includes(candidate)) {
    locale = candidate;
    localeFromPath = true;
    rest.shift();
  }
  locale ??= savedLocale(options);
  locale ??=
    negotiateLocale(options.acceptLanguage, options.locales) ??
    options.defaultLocale;

  const tabs = client.tabs;
  if (isTabHidden(tabs, rest))
    return { kind: 'not-found', reason: 'tab-hidden' };
  const section = rest.length === 0 ? [landingTab(tabs)] : rest;
  return {
    kind: 'rewrite',
    mode: 'host',
    pathname: `/${INTERNAL_PREFIX}/${record.spaceSlug}/${locale}/${section
      .map(encodeURIComponent)
      .join('/')}`,
    clientId: client.id,
    clientIds: [client.id],
    spaces: [record.spaceSlug],
    spaceSlug: record.spaceSlug,
    locale,
    localeFromPath,
    framingOrigins: [],
    detailView: client.detailView ?? 'embedded',
    unsupportedActions: client.unsupportedActions ?? 'hide',
    // Only a host with login can write: without it the list is empty.
    createActions: record.authConfig ? [...(client.createActions ?? [])] : [],
    ...(tabs ? { tabs: [...tabs] } : {}),
    landing: rest.length === 0,
    ...(record.authConfig ? { authConfig: record.authConfig } : {}),
    agentReplies,
    calls,
    callRecording,
  };
}

/**
 * Pure decision for one request. The host identifies the client in the host
 * delivery (A1); in the iframe delivery it is not used and the path alone
 * identifies the Space. Nothing the visitor can forge is trusted: hosts and
 * slugs are checked against the approved lists.
 *
 * Feature off (no approved clients and no mapped hosts): everything passes
 * through and `/embed` is not served. With hosts mapped, a host that is
 * neither mapped nor a main-app host is not served.
 */
export function resolve(
  host: string | null | undefined,
  path: string,
  config: WhiteLabelConfig,
  options: ResolveOptions,
): ResolveDecision {
  const hasEmbed = config.clients.length > 0;
  const hasHosts = config.hostClients.length > 0;
  if (!hasEmbed && !hasHosts) return { kind: 'pass' };

  if (hasHosts) {
    const requestHost = normaliseHost(host);
    const mapped = requestHost
      ? findMappedHost(config.hostClients, requestHost)
      : null;
    if (mapped) {
      return resolveMappedHost(mapped.client, mapped.record, path, options);
    }
    if (!requestHost || !isMainHost(config, requestHost)) {
      return { kind: 'not-found', reason: 'unknown-host' };
    }
  }

  // Compare the decoded, lower-cased first segment so `/%77l`, `/WL` and
  // `/Embed` can not slip past the prefix checks below.
  const first = firstSegment(path);

  // Internal tree reached directly from outside: never served.
  if (first === INTERNAL_PREFIX) {
    return { kind: 'not-found', reason: 'internal-prefix' };
  }
  if (first !== EMBED_PREFIX) return { kind: 'pass' };

  const segments = splitPath(path);
  // The raw prefix must be exactly `embed` (no encoded or re-cased variants).
  if (
    !segments ||
    segments[0] !== EMBED_PREFIX ||
    path.split('/')[1] !== EMBED_PREFIX
  ) {
    return { kind: 'not-found', reason: 'malformed-path' };
  }

  const [, slug, ...rest] = segments;
  if (!slug || !isValidSlug(slug)) {
    return { kind: 'not-found', reason: 'unapproved-space' };
  }

  const approving = config.clients.filter((client) =>
    client.spaces.some((space) => space.slug === slug),
  );
  const clientIds = approving.map((client) => client.id);
  if (approving.length === 0) {
    return { kind: 'not-found', reason: 'unapproved-space' };
  }
  // One client's settings apply, never a mix: the one the URL names (it must
  // approve this Space), else the only approving client, else the one whose
  // framing origins include the page that embeds this one (best guess from the
  // `Referer` of the first load). With several approving and no match,
  // defaults apply (below) and the origins are their union, so the page can load.
  // A supplied value, even an empty one, must match an approving client.
  const named = options.clientParam ?? null;
  let selected: WhiteLabelClientRecord | null = null;
  if (named !== null) {
    selected = approving.find((client) => client.id === named) ?? null;
    if (!selected) return { kind: 'not-found', reason: 'unapproved-space' };
  } else if (approving.length === 1) {
    selected = approving[0] ?? null;
  } else {
    selected = clientFromReferer(approving, slug, options.referer);
  }
  const origins = new Set<string>();
  for (const client of selected ? [selected] : approving) {
    for (const space of client.spaces) {
      if (space.slug !== slug) continue;
      for (const origin of space.framingOrigins) origins.add(origin);
    }
  }

  // Optional locale segment right after the slug. Locale codes and section
  // names are disjoint, so the first segment is unambiguous.
  let locale: string | null = null;
  const candidate = rest[0];
  if (candidate !== undefined && options.locales.includes(candidate)) {
    locale = candidate;
    rest.shift();
  }
  // No locale in the path: the saved language, then the browser, then the default.
  locale ??= savedLocale(options);
  locale ??=
    negotiateLocale(options.acceptLanguage, options.locales) ??
    options.defaultLocale;

  // `/embed/<slug>/api/...` is never served: the app's own `/api` is same-origin.
  if (rest[0] === API_PREFIX) {
    return { kind: 'not-found', reason: 'api-not-served' };
  }
  // The frame never has login: reads only (see `isReadMethod`).
  if (!isReadMethod(options.method)) {
    return { kind: 'not-found', reason: 'method-not-allowed' };
  }

  const tabs = selected?.tabs;
  if (isTabHidden(tabs, rest))
    return { kind: 'not-found', reason: 'tab-hidden' };
  const section = rest.length === 0 ? [landingTab(tabs)] : rest;
  return {
    kind: 'rewrite',
    mode: 'embed',
    pathname: `/${INTERNAL_PREFIX}/${slug}/${locale}/${section
      .map(encodeURIComponent)
      .join('/')}`,
    clientIds,
    ...(selected ? { clientId: selected.id } : {}),
    spaceSlug: slug,
    locale,
    framingOrigins: [...origins],
    detailView: selected?.detailView ?? 'embedded',
    unsupportedActions: selected?.unsupportedActions ?? 'hide',
    createActions: [...(selected?.createActions ?? [])],
    ...(tabs ? { tabs: [...tabs] } : {}),
    landing: rest.length === 0,
  };
}
