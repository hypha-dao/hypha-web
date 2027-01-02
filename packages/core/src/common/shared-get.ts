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
 * answer is never older than a request that was already on its way.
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
): Promise<SharedGetOutcome> {
  const id = `${authorizationOf(headers)}\n${url}`;
  const existing = inFlight.get(id);
  if (existing) {
    return { ...(await existing.promise), joined: true };
  }
  const entry: Entry = { url, promise: run(url, headers) };
  inFlight.set(id, entry);
  try {
    return { ...(await entry.promise), joined: false };
  } finally {
    // Only this entry: it may have been forgotten and replaced meanwhile.
    if (inFlight.get(id) === entry) inFlight.delete(id);
  }
}

/**
 * Later calls for the matching URLs start a new request instead of joining
 * one on its way. For a caller that has just changed what the URL returns:
 * a request sent before the change must not answer the read after it.
 */
export function forgetSharedGets(matches: (url: string) => boolean): void {
  for (const [id, entry] of inFlight) {
    if (matches(entry.url)) inFlight.delete(id);
  }
}
