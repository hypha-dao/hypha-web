/**
 * One request for the same GET asked at the same moment.
 *
 * For readers that cannot share an SWR entry because they store different
 * things (a roster page inside a loop that collects every page, a warm-up
 * that writes the entry a hook reads). While a request is on its way, a
 * second call for the same URL with the same `Authorization` value gets the
 * same answer instead of asking again.
 *
 * Nothing is kept once the request has settled: this is not a cache, and an
 * answer is never older than a request that was already on its way. The one
 * exception is asked for by both sides: a caller that passes `keepMs` lets
 * its 2xx answer be taken, for that long, by a caller that passes
 * `acceptAgeMs`. A caller that passes neither behaves as described above.
 *
 * Callers with different tokens (or one with and one without) never share:
 * the token is part of what identifies the request.
 */

export type SharedGetOutcome = (
  | { kind: 'ok'; status: number; data: unknown }
  | {
      kind: 'http-error';
      status: number;
      statusText: string;
      /** The response body as text, trimmed; empty when it could not be read. */
      errorText: string;
    }
  /** `fetch` rejected, or a 2xx body was not JSON. */
  | { kind: 'threw'; error: unknown }
) & {
  /** True when this call did not start the request but joined one on its way. */
  joined: boolean;
};

type Settled =
  | { kind: 'ok'; status: number; data: unknown }
  | {
      kind: 'http-error';
      status: number;
      statusText: string;
      errorText: string;
    }
  | { kind: 'threw'; error: unknown };

type Entry = { url: string; promise: Promise<Settled> };

const inFlight = new Map<string, Entry>();

type Kept = {
  url: string;
  status: number;
  data: unknown;
  /** When the answer arrived. */
  at: number;
  /** Not offered to anyone after this. */
  until: number;
};

/** The most answers kept at once; the oldest goes first. */
export const SHARED_GET_MAX_KEPT = 50;

const kept = new Map<string, Kept>();

function keep(id: string, entry: Kept) {
  // Re-inserted, so the map stays ordered from oldest to newest answer.
  kept.delete(id);
  for (const [key, value] of kept) {
    if (value.until <= entry.at) kept.delete(key);
  }
  while (kept.size >= SHARED_GET_MAX_KEPT) {
    const oldest = kept.keys().next();
    if (oldest.done) break;
    kept.delete(oldest.value);
  }
  kept.set(id, entry);
}

export type SharedGetOptions = {
  /**
   * Let this call's 2xx answer be taken for this long by later calls for the
   * same URL and token that pass `acceptAgeMs`. Changes nothing for this call.
   */
  keepMs?: number;
  /**
   * Take a kept answer that is at most this old instead of asking. For a
   * reader that only needs a recent answer (a list to pick names from), never
   * for one that must see a change it has just made.
   */
  acceptAgeMs?: number;
};

const authorizationOf = (headers: Record<string, string> | undefined) => {
  if (!headers) return '';
  for (const [name, value] of Object.entries(headers)) {
    if (name.toLowerCase() === 'authorization') return value;
  }
  return '';
};

async function run(
  url: string,
  headers: Record<string, string> | undefined,
): Promise<Settled> {
  try {
    const response = await fetch(url, { headers: headers ?? {} });
    if (!response.ok) {
      const errorText = (await response.text().catch(() => '')).trim();
      return {
        kind: 'http-error',
        status: response.status,
        statusText: response.statusText,
        errorText,
      };
    }
    return { kind: 'ok', status: response.status, data: await response.json() };
  } catch (error) {
    return { kind: 'threw', error };
  }
}

/**
 * GET `url` as JSON. Never rejects: the outcome says what happened, so each
 * caller keeps its own handling of an error status or a failed request.
 *
 * The request is sent with the headers of the call that started it.
 */
export async function sharedGet(
  url: string,
  headers?: Record<string, string>,
  options: SharedGetOptions = {},
): Promise<SharedGetOutcome> {
  const id = `${authorizationOf(headers)}\n${url}`;
  const keepMs = options.keepMs ?? 0;
  const keepIfOk = (settled: Settled, entry: Entry) => {
    if (keepMs <= 0 || settled.kind !== 'ok') return;
    // Forgotten while on its way: the URL's content changed, keep nothing.
    if (inFlight.get(id) !== entry) return;
    const at = Date.now();
    keep(id, {
      url,
      status: settled.status,
      data: settled.data,
      at,
      until: at + keepMs,
    });
  };
  const existing = inFlight.get(id);
  if (existing) {
    const settled = await existing.promise;
    keepIfOk(settled, existing);
    return { ...settled, joined: true };
  }
  const acceptAgeMs = options.acceptAgeMs ?? 0;
  if (acceptAgeMs > 0) {
    const recent = kept.get(id);
    if (recent) {
      const now = Date.now();
      if (recent.until > now && now - recent.at <= acceptAgeMs) {
        return {
          kind: 'ok',
          status: recent.status,
          data: recent.data,
          joined: true,
        };
      }
      if (recent.until <= now) kept.delete(id);
    }
  }
  const entry: Entry = { url, promise: run(url, headers) };
  inFlight.set(id, entry);
  try {
    const settled = await entry.promise;
    keepIfOk(settled, entry);
    return { ...settled, joined: false };
  } finally {
    // Only this entry: it may have been forgotten and replaced meanwhile.
    if (inFlight.get(id) === entry) inFlight.delete(id);
  }
}

/**
 * Later calls for the matching URLs start a new request instead of joining
 * one on its way. For a caller that has just changed what the URL returns:
 * a request sent before the change must not answer the read after it. Kept
 * answers for those URLs are dropped too.
 */
export function forgetSharedGets(matches: (url: string) => boolean): void {
  for (const [id, entry] of inFlight) {
    if (matches(entry.url)) inFlight.delete(id);
  }
  // A kept answer is from before the change as well.
  for (const [id, entry] of kept) {
    if (matches(entry.url)) kept.delete(id);
  }
}
