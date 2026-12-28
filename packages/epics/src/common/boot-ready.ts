/**
 * First-load gate. The opening frame stays until the page has committed.
 * A critical hold (the root redirect) keeps it up through the navigation.
 * Other holds are screen fetches: they may delay the frame briefly, then
 * their own skeletons take over.
 *
 * Path changes during the opening visit (e.g. `/{lang}` → space redirect)
 * must **not** dismiss the frame — that left a white/frozen gap on mobile
 * before the destination had painted.
 */
const ready = new Set<string>();
const holds = new Set<string>();
/** Holds that must keep the splash up (the root redirect). Screen fetches are not critical. */
const criticalHolds = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
let openingPath: string | null = null;
let dismissed = false;

function emit() {
  version += 1;
  for (const listener of listeners) listener();
}

export function markBootReady(id: string) {
  if (ready.has(id)) return;
  ready.add(id);
  emit();
}

export function isBootMarked(id: string) {
  return ready.has(id);
}

export function holdBoot(id: string, critical = false) {
  const already = holds.has(id);
  const alreadyCritical = criticalHolds.has(id);
  holds.add(id);
  if (critical) criticalHolds.add(id);
  else criticalHolds.delete(id);
  if (!already || alreadyCritical !== critical) emit();
}

export function releaseBoot(id: string) {
  const removed = holds.delete(id);
  const removedCritical = criticalHolds.delete(id);
  if (removed || removedCritical) emit();
}

export function subscribeBootReady(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getBootVersion() {
  return version;
}

export function countBootReady(ids: readonly string[]) {
  let count = 0;
  for (const id of ids) {
    if (ready.has(id)) count += 1;
  }
  return count;
}

export function bootHoldCount() {
  return holds.size;
}

export function bootCriticalHoldCount() {
  return criticalHolds.size;
}

export function isBootSettled(ids: readonly string[]) {
  return ids.every((id) => ready.has(id)) && holds.size === 0;
}

/**
 * The splash may leave when the first screen can paint.
 * A critical hold (root redirect) stays up so the blank underlay never shows.
 * Ordinary screen fetches may keep it briefly, then their own skeletons take
 * over — a slow roster, wallet, or font must not pin the frame.
 */
export function bootSplashShouldLeave(input: {
  forced: boolean;
  gatesReady: boolean;
  holds: number;
  criticalHolds?: number;
  contentBudgetElapsed?: boolean;
}) {
  const critical = input.criticalHolds ?? 0;
  if (critical > 0) return false;
  if (input.forced || input.contentBudgetElapsed) return true;
  if (input.holds > 0) return false;
  return input.gatesReady;
}

/** True after the opening frame has finished its exit animation. */
export function isBootDismissed() {
  return dismissed;
}

export function dismissBoot() {
  if (dismissed) return;
  dismissed = true;
  // Covered skeletons read this flag. Without a notification they stay blank
  // after the frame leaves.
  emit();
}

/**
 * Remember the first path for diagnostics. Redirects and soft navigations
 * during boot must keep the splash until gates settle — do not dismiss here.
 */
export function noteBootPath(path: string) {
  if (!path) return;
  if (openingPath == null) openingPath = path;
}

export function getBootOpeningPath() {
  return openingPath;
}

export function resetBootReadyForTests() {
  ready.clear();
  holds.clear();
  criticalHolds.clear();
  version = 0;
  openingPath = null;
  dismissed = false;
}
