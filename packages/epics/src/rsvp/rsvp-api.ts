import {
  RSVP_TIME_ZONE_HEADER,
  type MyRsvp,
  type PublicRsvpEvent,
  type RsvpBodyInput,
  type RsvpEmailInput,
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

export type RsvpFile = { filename: string; content: Blob };

export type RsvpApi = {
  event(langs: readonly string[]): Promise<RsvpAnswer<PublicRsvpEvent>>;
  me(): Promise<RsvpAnswer<MyRsvp>>;
  save(body: RsvpBodyInput): Promise<RsvpAnswer<MyRsvp>>;
  /** The saved RSVP, now also live. Nothing else in it changes. */
  joinLive(): Promise<RsvpAnswer<MyRsvp>>;
  /** Where the event emails go. Another address than the sign-in's gets a link first. */
  setEmail(input: RsvpEmailInput): Promise<RsvpAnswer<MyRsvp>>;
  createProfile(names: {
    firstName: string;
    lastName: string;
  }): Promise<RsvpAnswer<unknown>>;
  /** Every RSVP of the event as a file, for its organisers. */
  exportAll(): Promise<RsvpAnswer<RsvpFile>>;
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

async function fileOf(response: Response): Promise<RsvpFile> {
  const name = /filename="([^"]+)"/.exec(
    response.headers.get('Content-Disposition') ?? '',
  )?.[1];
  return { filename: name ?? 'rsvps.csv', content: await response.blob() };
}

async function call<T>(
  url: string,
  init: RequestInit = {},
  read: (response: Response) => Promise<T> = (response) => response.json(),
): Promise<RsvpAnswer<T>> {
  try {
    const response = await fetch(url, { cache: 'no-store', ...init });
    if (response.ok) return { ok: true, value: await read(response) };
    const body = await response.json();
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
    read?: (response: Response) => Promise<T>,
  ): Promise<RsvpAnswer<T>> {
    const token = await tokenFrom(getToken);
    if (!token) return { ok: false, error: 'unauthorized' };
    const init = {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        [RSVP_TIME_ZONE_HEADER]:
          Intl.DateTimeFormat().resolvedOptions().timeZone ?? '',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    };
    return call<T>(url, init, read);
  }
  return {
    event: (langs) =>
      call(`${base}?lang=${encodeURIComponent(langs.join(','))}`),
    me: () => signedIn(`${base}/me`),
    save: (body) => signedIn(`${base}/me`, 'PUT', body),
    joinLive: () => signedIn(`${base}/me`, 'PATCH', { attendance: 'both' }),
    setEmail: (input) => signedIn(`${base}/me/email`, 'POST', input),
    createProfile: (names) =>
      signedIn('/api/v1/people/me/profile', 'POST', names),
    exportAll: () => signedIn(`${base}/export`, 'GET', undefined, fileOf),
  };
}
