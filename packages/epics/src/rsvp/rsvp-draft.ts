import type { RsvpChoice, RsvpTracking, RsvpValues } from './rsvp-values';

/**
 * What must survive a reload, kept per event in this tab only. Signing in with Google leaves the
 * page and comes back.
 */
export type RsvpDraft = {
  values?: RsvpValues;
  /** The form the values were given to. */
  formVersion?: string;
  tracking?: RsvpTracking;
  /** The values the guest set, where the form also shows one by itself. */
  chosen?: RsvpChoice[];
  /** The last account that had this form, if any. */
  owner?: string;
  /** The answers come from another account, and what `owner` has saved is not known yet. */
  carried?: boolean;
  /** The guest was changing a saved RSVP. */
  editing?: boolean;
  /** When the guest pressed the button and went to sign in: the RSVP is sent on return. */
  pendingAt?: number;
};

const PENDING_FOR_MS = 30 * 60 * 1000;
const UTM_KEYS = ['source', 'medium', 'campaign', 'term', 'content'] as const;

const storageKey = (slug: string) => `hypha:rsvp:v1:${slug}`;

export function readDraft(slug: string): RsvpDraft {
  try {
    const stored: unknown = JSON.parse(
      window.sessionStorage.getItem(storageKey(slug)) ?? '{}',
    );
    return stored && typeof stored === 'object' ? (stored as RsvpDraft) : {};
  } catch {
    return {};
  }
}

export function writeDraft(slug: string, draft: RsvpDraft): void {
  try {
    window.sessionStorage.setItem(storageKey(slug), JSON.stringify(draft));
  } catch {
    // No storage: the form still works, only a reload loses it.
  }
}

export function clearDraft(slug: string): void {
  try {
    window.sessionStorage.removeItem(storageKey(slug));
  } catch {
    // As above.
  }
}

export const isPending = ({ pendingAt }: RsvpDraft): boolean =>
  typeof pendingAt === 'number' && Date.now() - pendingAt < PENDING_FOR_MS;

/** `ref` and the `utm_` values of a URL. Empty when it has none. */
export function trackingFrom(search: string): RsvpTracking {
  const params = new URLSearchParams(search);
  const ref = params.get('ref')?.trim();
  const utm = Object.fromEntries(
    UTM_KEYS.flatMap((key) => {
      const value = params.get(`utm_${key}`)?.trim();
      return value ? [[key, value]] : [];
    }),
  );
  return {
    ...(ref ? { ref } : {}),
    ...(Object.keys(utm).length > 0 ? { utm } : {}),
  };
}

/** The same page in another form language, with `ref` and UTM kept. */
export function langHref(lang: string, tracking: RsvpTracking): string {
  const params = new URLSearchParams({ lang });
  if (tracking.ref) params.set('ref', tracking.ref);
  for (const [key, value] of Object.entries(tracking.utm ?? {}))
    if (value) params.set(`utm_${key}`, value);
  return `?${params}`;
}
