import {
  RSVP_TIME_ZONE_HEADER,
  type MyRsvp,
  type PublicRsvpEvent,
  type RsvpBodyInput,
  type RsvpIssue,
} from '@hypha-platform/core/rsvp';

export type RsvpFailure = {
  ok: false;
  /** The API's error code, or `network` when there was no usable answer. */
  error: string;
  issues?: RsvpIssue[];
  retryAfterSeconds?: number;
};
export type RsvpAnswer<T> = { ok: true; value: T } | RsvpFailure;

export type RsvpApi = {
  event(langs: readonly string[]): Promise<RsvpAnswer<PublicRsvpEvent>>;
  me(): Promise<RsvpAnswer<MyRsvp>>;
  save(body: RsvpBodyInput): Promise<RsvpAnswer<MyRsvp>>;
  /** The saved RSVP, now also live. Nothing else in it changes. */
  joinLive(): Promise<RsvpAnswer<MyRsvp>>;
  createProfile(names: {
    firstName: string;
    lastName: string;
  }): Promise<RsvpAnswer<unknown>>;
};

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Privy can say "signed in" a moment before it has a token. */
async function tokenFrom(getToken: () => Promise<string | null>) {
  for (let attempt = 0; attempt < 8; attempt++) {
    if (attempt > 0) await sleep(150 * attempt);
    const token = await getToken().catch(() => null);
    if (token?.trim()) return token.trim();
  }
  return null;
}

async function call<T>(
  url: string,
  init: RequestInit = {},
): Promise<RsvpAnswer<T>> {
  try {
    const response = await fetch(url, { cache: 'no-store', ...init });
    const body = await response.json();
    if (response.ok) return { ok: true, value: body as T };
    const retryAfter = Number(response.headers.get('Retry-After'));
    return {
      ok: false,
      error: typeof body?.error === 'string' ? body.error : 'internal_error',
      ...(Array.isArray(body?.issues) ? { issues: body.issues } : {}),
      ...(retryAfter > 0 ? { retryAfterSeconds: retryAfter } : {}),
    };
  } catch {
    return { ok: false, error: 'network' };
  }
}

export function createRsvpApi(
  slug: string,
  getToken: () => Promise<string | null>,
): RsvpApi {
  const base = `/api/v1/rsvp/${encodeURIComponent(slug)}`;
  async function signedIn<T>(
    url: string,
    method = 'GET',
    body?: unknown,
  ): Promise<RsvpAnswer<T>> {
    const token = await tokenFrom(getToken);
    if (!token) return { ok: false, error: 'unauthorized' };
    return call<T>(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        [RSVP_TIME_ZONE_HEADER]:
          Intl.DateTimeFormat().resolvedOptions().timeZone ?? '',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  return {
    event: (langs) =>
      call(`${base}?lang=${encodeURIComponent(langs.join(','))}`),
    me: () => signedIn(`${base}/me`),
    save: (body) => signedIn(`${base}/me`, 'PUT', body),
    joinLive: () => signedIn(`${base}/me`, 'PATCH', { attendance: 'both' }),
    createProfile: (names) =>
      signedIn('/api/v1/people/me/profile', 'POST', names),
  };
}
