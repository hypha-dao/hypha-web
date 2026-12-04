/**
 * First-load gate. The opening frame stays until every required piece has
 * reported in, and until any screen that is still fetching has released its
 * hold. A hold is a screen that mounted and is not ready yet.
 */
const ready = new Set<string>();
const holds = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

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

export function resetBootReadyForTests() {
  ready.clear();
  holds.clear();
  version = 0;
}
