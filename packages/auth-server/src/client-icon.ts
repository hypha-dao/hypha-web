import { createHash } from 'node:crypto';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import type { AuthDbPool } from './db';
import { classifyClient, type ClientKind } from './consent';

/**
 * The app's icon on the consent and connected-apps pages. The person's browser never loads it
 * from the app's host: the pages point at our own route (`CLIENT_ICON_PATH`), which fetches the
 * stored icon on the server, checks it and serves a copy. Only for apps whose icon address comes
 * from a source Hypha trusts:
 * - `registered`: Hypha set the row by hand, so any https host;
 * - `cimd`: the address must be on the proven domain (the host of the client id) or one of its
 *   subdomains, or on a host listed for that domain in `CIMD_ICON_HOSTS`;
 * - `dcr`: never (the app chose everything about itself).
 * The badge stays the one place that says how much Hypha checked; an icon never replaces it.
 */
export const CLIENT_ICON_PATH = '/auth/client-icon';

/** Largest icon served, in bytes. */
export const CLIENT_ICON_MAX_BYTES = 64 * 1024;
/** Largest width or height, in pixels: a small file can declare a huge image. */
export const CLIENT_ICON_MAX_SIDE = 1024;
/** Time allowed for the whole fetch, body included. */
export const CLIENT_ICON_TIMEOUT_MS = 5000;

/**
 * Hosts Hypha checked that serve the icon of an app proven by a given domain, when the app's
 * metadata document names a logo outside that domain (a CDN). Keyed by the proven host (the host
 * of the client id). Each entry is a decision: add one only after checking the host belongs to
 * the same company.
 */
export const CIMD_ICON_HOSTS: Readonly<Record<string, readonly string[]>> = {
  // ChatGPT's document (https://chatgpt.com/oauth/client.json) names its logo on OpenAI's CDN.
  'chatgpt.com': ['persistent.oaistatic.com'],
};

const hostOf = (value: string): string | null => {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return null;
  }
};

/**
 * Whether a stored icon address may be shown for this kind of app. The address must be https,
 * without credentials or a port. The host's addresses are checked again when it is fetched (public
 * addresses only).
 */
export function isIconAddressAllowed(input: {
  kind: ClientKind;
  clientId: string;
  icon: string | null | undefined;
}): boolean {
  const { kind, clientId, icon } = input;
  if (!icon || kind === 'dcr') return false;
  let url: URL;
  try {
    url = new URL(icon);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port)
    return false;
  if (kind === 'registered') return true;
  const proven = hostOf(clientId);
  if (!proven) return false;
  const host = url.hostname.toLowerCase();
  return (
    host === proven ||
    host.endsWith(`.${proven}`) ||
    (CIMD_ICON_HOSTS[proven] ?? []).includes(host)
  );
}

/** Short hash of the icon address: part of the icon's link, so a new address is a new link. */
export function iconVersion(icon: string): string {
  return createHash('sha256').update(icon).digest('hex').slice(0, 16);
}

/**
 * The page's link to the app's icon, or null when there is none to show. Named by the row's
 * internal id (never the client id, which the connected-apps page does not send to the browser).
 */
export function clientIconPath(row: {
  rowId: string | null | undefined;
  kind: ClientKind;
  clientId: string;
  icon: string | null | undefined;
}): string | null {
  if (!row.rowId || !row.icon) return null;
  if (!isIconAddressAllowed(row)) return null;
  return `${CLIENT_ICON_PATH}/${encodeURIComponent(row.rowId)}?v=${iconVersion(
    row.icon,
  )}`;
}

export type IconType = 'image/png' | 'image/jpeg' | 'image/webp';
export type CheckedIcon = { type: IconType; width: number; height: number };

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));
const u16be = (b: Uint8Array, i: number) => (b[i]! << 8) | b[i + 1]!;
const u32be = (b: Uint8Array, i: number) =>
  ((b[i]! << 24) >>> 0) + ((b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!);
const u24le = (b: Uint8Array, i: number) =>
  b[i]! | (b[i + 1]! << 8) | (b[i + 2]! << 16);

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function checkPng(b: Uint8Array): CheckedIcon | null {
  if (b.length < 33 || ascii(b, 12, 4) !== 'IHDR') return null;
  const width = u32be(b, 16);
  const height = u32be(b, 20);
  // An animated PNG declares `acTL` before its first image data.
  for (let at = 8; at + 8 <= b.length; ) {
    const length = u32be(b, at);
    const type = ascii(b, at + 4, 4);
    if (type === 'acTL') return null;
    if (type === 'IDAT' || type === 'IEND') break;
    at += 12 + length;
  }
  return { type: 'image/png', width, height };
}

/** Start-of-frame markers carry the size; C4 (DHT), C8 (JPG) and CC (DAC) are not frames. */
const isStartOfFrame = (m: number) =>
  m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

function checkJpeg(b: Uint8Array): CheckedIcon | null {
  for (let at = 2; at + 4 <= b.length; ) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1]!;
    if (marker === 0xff) {
      at += 1; // fill byte
      continue;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      at += 2; // markers without a length
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // image data before any frame header
    const length = u16be(b, at + 2);
    if (isStartOfFrame(marker)) {
      if (at + 9 > b.length) return null;
      return {
        type: 'image/jpeg',
        height: u16be(b, at + 5),
        width: u16be(b, at + 7),
      };
    }
    if (length < 2) return null;
    at += 2 + length;
  }
  return null;
}

function checkWebp(b: Uint8Array): CheckedIcon | null {
  if (b.length < 30) return null;
  const chunk = ascii(b, 12, 4);
  if (chunk === 'VP8 ') {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return {
      type: 'image/webp',
      width: (b[26]! | (b[27]! << 8)) & 0x3fff,
      height: (b[28]! | (b[29]! << 8)) & 0x3fff,
    };
  }
  if (chunk === 'VP8L') {
    if (b[20] !== 0x2f) return null;
    return {
      type: 'image/webp',
      width: 1 + (((b[22]! & 0x3f) << 8) | b[21]!),
      height:
        1 + (((b[24]! & 0x0f) << 10) | (b[23]! << 2) | ((b[22]! & 0xc0) >> 6)),
    };
  }
  if (chunk === 'VP8X') {
    if (b[20]! & 0x02) return null; // animated
    return {
      type: 'image/webp',
      width: 1 + u24le(b, 24),
      height: 1 + u24le(b, 27),
    };
  }
  return null;
}

/**
 * The type and size of an icon, read from its first bytes (never from the host's header).
 * Accepts still PNG, JPEG and WebP up to `CLIENT_ICON_MAX_SIDE` on each side; anything else
 * (SVG, GIF, animated PNG or WebP, other formats, a broken header) is null.
 */
export function checkIconBytes(bytes: Uint8Array): CheckedIcon | null {
  let checked: CheckedIcon | null = null;
  if (PNG_SIGNATURE.every((byte, i) => bytes[i] === byte))
    checked = checkPng(bytes);
  else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    checked = checkJpeg(bytes);
  else if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP')
    checked = checkWebp(bytes);
  if (!checked) return null;
  const { width, height } = checked;
  if (width < 1 || height < 1) return null;
  if (width > CLIENT_ICON_MAX_SIDE || height > CLIENT_ICON_MAX_SIDE)
    return null;
  return checked;
}

/**
 * Fetches one https resource. In production this is the CIMD library's transport
 * (`fetchClientMetadataResource` from `@better-auth/cimd/node`): https only, one DNS lookup whose
 * answers must all be public addresses, the connection pinned to the checked address (so a
 * second lookup cannot point elsewhere), and redirects never followed.
 */
export type IconResourceFetch = (
  url: string,
  init: RequestInit,
) => Promise<Response>;

/** The production transport: the same one the CIMD library uses for metadata documents. */
export const fetchIconResource: IconResourceFetch = async (url, init) =>
  fetchClientMetadataResource(url, init);

export type FetchedIcon = { bytes: Uint8Array; type: IconType };

async function readLimited(
  response: Response,
  max: number,
  signal: AbortSignal,
): Promise<Uint8Array | null> {
  const reader = response.body?.getReader();
  if (!reader) return null;
  // At the deadline the pending read is cancelled, so nothing keeps reading after it.
  const stop = () => void reader.cancel().catch(() => undefined);
  signal.addEventListener('abort', stop, { once: true });
  try {
    const parts: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (signal.aborted) return null;
      if (done) break;
      total += value.byteLength;
      if (total > max) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      parts.push(value);
    }
    const bytes = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
      bytes.set(part, at);
      at += part.byteLength;
    }
    return bytes;
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

const dropBody = (response: Response) =>
  void response.body?.cancel().catch(() => undefined);

async function fetchAndCheck(
  icon: string,
  fetchResource: IconResourceFetch,
  signal: AbortSignal,
): Promise<FetchedIcon | null> {
  let response: Response;
  try {
    response = await fetchResource(icon, {
      method: 'GET',
      headers: { Accept: 'image/png, image/jpeg, image/webp' },
      redirect: 'error',
      signal,
    });
  } catch {
    return null;
  }
  // An answer that arrives after the deadline is dropped unread.
  if (signal.aborted || response.status !== 200 || response.redirected) {
    dropBody(response);
    return null;
  }
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > CLIENT_ICON_MAX_BYTES) {
    dropBody(response);
    return null;
  }
  let bytes: Uint8Array | null;
  try {
    bytes = await readLimited(response, CLIENT_ICON_MAX_BYTES, signal);
  } catch {
    return null;
  }
  if (!bytes) return null;
  const checked = checkIconBytes(bytes);
  return checked ? { bytes, type: checked.type } : null;
}

/**
 * Fetches an icon and checks it. Null on any failure: a refused or failed connection, a redirect
 * or any status but 200, a body over `CLIENT_ICON_MAX_BYTES`, the time limit, or bytes that are
 * not an accepted image. The time limit covers the whole fetch, the address lookup included (the
 * transport looks up the host before it watches the abort signal), and the body.
 */
export async function fetchClientIcon(
  icon: string,
  fetchResource: IconResourceFetch,
  timeoutMs = CLIENT_ICON_TIMEOUT_MS,
): Promise<FetchedIcon | null> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      fetchAndCheck(icon, fetchResource, controller.signal),
      deadline,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The checked icon of one stored app, named by its row id and the version in its link. Null when
 * the row is unknown or disabled, its kind may not show an icon, its address is not allowed, the
 * version is not the current address's (an old or made-up link), or the fetch or check fails.
 */
export async function loadClientIcon(
  pool: Pick<AuthDbPool, 'query'>,
  rowId: string,
  version: string,
  fetchResource: IconResourceFetch,
): Promise<FetchedIcon | null> {
  const { rows } = await pool.query<{
    clientId: string;
    icon: string | null;
    disabled: boolean | null;
    clientDiscoveryId: string | null;
    registration: string | null;
  }>(
    `select "clientId", icon, disabled, "clientDiscoveryId",
            metadata->>'registration' as registration
       from as_oauth_client where id = $1 limit 1`,
    [rowId],
  );
  const row = rows[0];
  if (!row || row.disabled || !row.icon) return null;
  const kind = classifyClient({
    clientDiscoveryId: row.clientDiscoveryId,
    registration: row.registration,
  });
  if (!isIconAddressAllowed({ kind, clientId: row.clientId, icon: row.icon }))
    return null;
  if (version !== iconVersion(row.icon)) return null;
  return fetchClientIcon(row.icon, fetchResource);
}

/** Headers of every answer of the icon route. */
const ICON_BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
} as const;

/** A served icon: a week on the CDN, a day in the browser (a new address is a new link). */
export const CLIENT_ICON_CACHE = 'public, max-age=86400, s-maxage=604800';
/** No icon: retried after ten minutes at most, so a broken host is not hit on every view. */
export const CLIENT_ICON_MISS_CACHE = 'public, max-age=600, s-maxage=600';

export function clientIconResponse(icon: FetchedIcon | null): Response {
  if (!icon)
    return new Response('Not Found', {
      status: 404,
      headers: {
        ...ICON_BASE_HEADERS,
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': CLIENT_ICON_MISS_CACHE,
      },
    });
  return new Response(icon.bytes as BodyInit, {
    status: 200,
    headers: {
      ...ICON_BASE_HEADERS,
      'Content-Type': icon.type,
      'Content-Length': String(icon.bytes.byteLength),
      'Content-Disposition': 'inline',
      'Cache-Control': CLIENT_ICON_CACHE,
    },
  });
}

/** Row ids are library-made ids: letters, digits, `-` and `_` only. */
const ROW_ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const VERSION_RE = /^[0-9a-f]{16}$/;

/**
 * The icon route: `GET /auth/client-icon/<row id>?v=<version>`. Anyone may call it (it serves
 * only the checked icon of a known app, never an address given by the caller). Every failure is
 * the same 404, so the route says nothing about which check failed. The host check is the
 * caller's (the authorization server's own host only).
 */
export async function handleClientIconRequest(
  request: Request,
  rowId: string,
  deps: {
    pool: Pick<AuthDbPool, 'query'>;
    fetchResource: IconResourceFetch;
  },
): Promise<Response> {
  const version = new URL(request.url).searchParams.get('v') ?? '';
  if (!ROW_ID_RE.test(rowId) || !VERSION_RE.test(version))
    return clientIconResponse(null);
  try {
    return clientIconResponse(
      await loadClientIcon(deps.pool, rowId, version, deps.fetchResource),
    );
  } catch {
    return clientIconResponse(null);
  }
}
