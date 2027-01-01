/**
 * A visit history is stored per owner: the list and the last-opened space are
 * under these keys followed by `:` and the owner. The bare keys held one
 * history for the whole browser before that; see
 * {@link migrateSharedRecentSpaceHistory}.
 */
const RECENT_SPACE_STORAGE_KEY = 'hypha:recent-space-slugs';
const RECENT_SPACE_HISTORY_EVENT = 'hypha:recent-space-slugs:changed';
const LAST_ACTIVE_SPACE_STORAGE_KEY = 'hypha:last-active-space-slug';
/** Whose history the bare keys held, where that was recorded. */
const SHARED_HISTORY_OWNER_STORAGE_KEY = 'hypha:recent-space-owner';

/** The owner while nobody is signed in: the visitor of this browser. */
export const RECENT_SPACE_ANONYMOUS_OWNER = 'anonymous';

/**
 * Whose history is read and written now: a member's id, or
 * {@link RECENT_SPACE_ANONYMOUS_OWNER}. Null while that is not known (the
 * session is still being read) or a member is signing out: then there is no
 * history to read, and nothing is recorded.
 *
 * Kept in memory, not in storage, so a page never starts with the history of
 * whoever was here before: it has none until it knows who is here now.
 */
let currentOwner: string | null = null;
const ownerListeners = new Set<() => void>();

function slugsKey(owner: string): string {
  return `${RECENT_SPACE_STORAGE_KEY}:${owner}`;
}

function lastActiveKey(owner: string): string {
  return `${LAST_ACTIVE_SPACE_STORAGE_KEY}:${owner}`;
}
/** How many recent spaces the left rail / AI “recent” chips show. */
export const MAX_VISIBLE_RECENT_SPACES = 5;
/**
 * Rolling MRU queue of spaces the member opened (most recent first).
 * Longer than the visible rail so home “Step into a space” can order by visit.
 */
export const MAX_RECENT_SPACE_HISTORY = 64;

function normalizeSlug(slug?: string | null): string | null {
  if (typeof slug !== 'string') return null;
  const trimmed = slug.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeQueue(
  slugs: Array<string | null | undefined>,
  options?: { excludeSlug?: string | null },
): string[] {
  const exclude = normalizeSlug(options?.excludeSlug);
  const queue: string[] = [];
  const seen = new Set<string>();

  for (const candidate of slugs) {
    const slug = normalizeSlug(candidate);
    if (!slug) continue;
    if (exclude && slug === exclude) continue;
    if (seen.has(slug)) continue;
    seen.add(slug);
    queue.push(slug);
    if (queue.length >= MAX_RECENT_SPACE_HISTORY) break;
  }

  return queue;
}

function sameQueue(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((slug, index) => slug === b[index]);
}

function readStoredSlugs(key: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizeQueue(parsed);
  } catch {
    return [];
  }
}

function readStoredSlug(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return normalizeSlug(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

function removeStored(...keys: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
    // Ignore storage failures so navigation isn't blocked.
  }
}

function announceRecentSpaceSlugs(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(RECENT_SPACE_HISTORY_EVENT));
}

/**
 * Add a history to the one an owner already has, the added one first (it is
 * the more recent). Nothing is written when there is nothing to add.
 */
function addToStoredHistory(
  owner: string,
  added: { slugs: string[]; lastActive: string | null },
): void {
  if (typeof window === 'undefined') return;
  if (added.slugs.length === 0 && !added.lastActive) return;
  try {
    if (added.slugs.length > 0) {
      window.localStorage.setItem(
        slugsKey(owner),
        JSON.stringify(
          normalizeQueue([...added.slugs, ...readStoredSlugs(slugsKey(owner))]),
        ),
      );
    }
    if (added.lastActive) {
      window.localStorage.setItem(lastActiveKey(owner), added.lastActive);
    }
  } catch {
    // Ignore storage failures so navigation isn't blocked.
  }
}

/** Whose history is read and written now. Null: nobody's, see above. */
export function currentRecentSpaceOwner(): string | null {
  return currentOwner;
}

export function subscribeRecentSpaceOwner(listener: () => void): () => void {
  ownerListeners.add(listener);
  return () => {
    ownerListeners.delete(listener);
  };
}

/**
 * Say whose history is read and written from now on, or null for nobody's.
 * Each owner has their own, so nothing is dropped by a change of owner: a
 * member who signs in again finds theirs as they left it.
 *
 * A member who signs in also takes over what the signed-out visitor of this
 * browser opened before, as the most recent visits.
 */
export function setRecentSpaceOwner(owner: string | null): void {
  const next = normalizeSlug(owner);
  if (next === currentOwner) return;
  currentOwner = next;
  if (next && next !== RECENT_SPACE_ANONYMOUS_OWNER) {
    addToStoredHistory(next, {
      slugs: readStoredSlugs(slugsKey(RECENT_SPACE_ANONYMOUS_OWNER)),
      lastActive: readStoredSlug(lastActiveKey(RECENT_SPACE_ANONYMOUS_OWNER)),
    });
    removeStored(
      slugsKey(RECENT_SPACE_ANONYMOUS_OWNER),
      lastActiveKey(RECENT_SPACE_ANONYMOUS_OWNER),
    );
  }
  for (const listener of [...ownerListeners]) listener();
  announceRecentSpaceSlugs();
}

/**
 * Move the one history this browser had for everybody to its owner. Call with
 * who is here now (a member's id or {@link RECENT_SPACE_ANONYMOUS_OWNER}),
 * once that is known.
 *
 * - It was stored with its owner: it becomes that owner's, whoever is here
 *   now.
 * - It was stored before owners were recorded: it becomes the member's who is
 *   signed in now. With nobody signed in there is nobody to give it to, and
 *   it is dropped rather than handed to whoever signs in next.
 */
export function migrateSharedRecentSpaceHistory(knownOwner: string): void {
  if (typeof window === 'undefined') return;
  const shared = {
    slugs: readStoredSlugs(RECENT_SPACE_STORAGE_KEY),
    lastActive: readStoredSlug(LAST_ACTIVE_SPACE_STORAGE_KEY),
  };
  const recordedOwner = readStoredSlug(SHARED_HISTORY_OWNER_STORAGE_KEY);
  const owner =
    recordedOwner ??
    (knownOwner === RECENT_SPACE_ANONYMOUS_OWNER ? null : knownOwner);
  if (owner) addToStoredHistory(owner, shared);
  removeStored(
    RECENT_SPACE_STORAGE_KEY,
    LAST_ACTIVE_SPACE_STORAGE_KEY,
    SHARED_HISTORY_OWNER_STORAGE_KEY,
  );
}

export function readRecentSpaceSlugs(): string[] {
  if (!currentOwner) return [];
  return readStoredSlugs(slugsKey(currentOwner));
}

export function writeRecentSpaceSlugs(slugs: string[]): void {
  if (typeof window === 'undefined' || !currentOwner) return;
  const normalized = normalizeQueue(slugs);
  if (sameQueue(normalized, readRecentSpaceSlugs())) return;
  try {
    window.localStorage.setItem(
      slugsKey(currentOwner),
      JSON.stringify(normalized),
    );
    announceRecentSpaceSlugs();
  } catch {
    // Ignore storage failures (private mode / quota issues) to avoid blocking navigation.
  }
}

export function sanitizeRecentSpaceSlugs(activeSlug?: string | null): string[] {
  const next = normalizeQueue(readRecentSpaceSlugs(), {
    excludeSlug: activeSlug,
  });
  writeRecentSpaceSlugs(next);
  return next;
}

/**
 * Mark a space as visited (MRU): move it to the front of the queue.
 */
export function recordRecentSpaceVisit(slug?: string | null): string[] {
  const visited = normalizeSlug(slug);
  if (!visited) return readRecentSpaceSlugs();
  const current = readRecentSpaceSlugs();
  const next = normalizeQueue([visited, ...current]);
  writeRecentSpaceSlugs(next);
  return next;
}

/**
 * Route transition queue update (from -> to):
 * - prepend exited space (`from`) to top
 * - remove active destination (`to`) from queue
 * - keep the last {@link MAX_RECENT_SPACE_HISTORY} entries
 *
 * @deprecated Prefer `recordRecentSpaceVisit` / `syncRecentSpacesForActiveSlug`.
 */
export function recordRecentSpaceTransition(
  fromSlug?: string | null,
  toSlug?: string | null,
): string[] {
  const from = normalizeSlug(fromSlug);
  const to = normalizeSlug(toSlug);
  const current = readRecentSpaceSlugs();
  const base = normalizeQueue(current, { excludeSlug: to });
  const next =
    from && from !== to
      ? normalizeQueue([from, ...base], { excludeSlug: to })
      : base;
  writeRecentSpaceSlugs(next);
  return next;
}

export function subscribeRecentSpaceSlugs(
  onChange: (slugs: string[]) => void,
): () => void {
  if (typeof window === 'undefined') return () => undefined;

  const sync = () => onChange(readRecentSpaceSlugs());
  const onStorage = (event: StorageEvent) => {
    // Another tab changed a history: only the current owner's is shown here.
    if (event.key && (!currentOwner || event.key !== slugsKey(currentOwner))) {
      return;
    }
    sync();
  };

  window.addEventListener('storage', onStorage);
  window.addEventListener(RECENT_SPACE_HISTORY_EVENT, sync);
  // A list read while rendering can be from before it was known who is here:
  // that is settled between the render and this subscription when both are in
  // the same update. So the list as it is now is given once, here.
  sync();
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(RECENT_SPACE_HISTORY_EVENT, sync);
  };
}

/** Space the member last opened. Kept after they leave it. */
export function readLastActiveSpaceSlug(): string | null {
  if (!currentOwner) return null;
  return readStoredSlug(lastActiveKey(currentOwner));
}

/** Drop the visit history of the current owner. */
export function clearRecentSpaceHistory(): void {
  writeLastActiveSpaceSlug(null);
  writeRecentSpaceSlugs([]);
}

function writeLastActiveSpaceSlug(slug?: string | null): void {
  if (typeof window === 'undefined' || !currentOwner) return;
  const normalized = normalizeSlug(slug);
  try {
    if (normalized) {
      window.localStorage.setItem(lastActiveKey(currentOwner), normalized);
    } else {
      window.localStorage.removeItem(lastActiveKey(currentOwner));
    }
  } catch {
    // Ignore storage failures so navigation isn't blocked.
  }
}

/**
 * Remount-safe recents updater.
 *
 * Records each distinct space the member opens (visit-on-enter). Persists
 * "last active space" so transitions still work when panels remount.
 */
export function syncRecentSpacesForActiveSlug(
  activeSlug?: string | null,
): string[] {
  // Nobody to record it for: not known yet, or a member is signing out.
  if (!currentOwner) return [];
  const active = normalizeSlug(activeSlug);
  const previousActive = readLastActiveSpaceSlug();

  // Leaving a space must keep the last one. Clearing it made Spaces and the
  // app root fall through to the first membership instead of the space opened.
  if (!active) {
    return readRecentSpaceSlugs();
  }

  if (previousActive === active) {
    const current = readRecentSpaceSlugs();
    if (current[0] === active) return current;
    return recordRecentSpaceVisit(active);
  }

  const next = recordRecentSpaceVisit(active);
  writeLastActiveSpaceSlug(active);
  return next;
}
