/**
 * First-load gate. The opening frame stays until every required piece has
 * reported in, and until any screen that is still fetching has released its
 * hold. A hold is a screen that mounted and is not ready yet.
 *
 * Path changes during the opening visit (e.g. `/{lang}` → space redirect)
 * must **not** dismiss the frame — that left a white/frozen gap on mobile
 * before the destination had painted.
 */
const ready = new Set<string>();
const holds = new Set<string>();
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

export function holdBoot(id: string) {
  if (holds.has(id)) return;
  holds.add(id);
  emit();
}

export function releaseBoot(id: string) {
  if (!holds.delete(id)) return;
  emit();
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

export function isBootSettled(ids: readonly string[]) {
  return ids.every((id) => ready.has(id)) && holds.size === 0;
}

/**
 * The splash may leave only when nothing is still holding.
 * A safety timer must not uncover the blank root underlay while a redirect
 * or a screen fetch is in progress.
 */
export function bootSplashShouldLeave(input: {
  forced: boolean;
  gatesReady: boolean;
  holds: number;
}) {
  if (input.holds > 0) return false;
  return input.forced || input.gatesReady;
}

/** True after the opening frame has finished its exit animation. */
export function isBootDismissed() {
  return dismissed;
}

export function dismissBoot() {
  dismissed = true;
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
  version = 0;
  openingPath = null;
  dismissed = false;
}
