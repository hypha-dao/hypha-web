import fs from 'node:fs';
import path from 'node:path';

/** `[param]`, `[...param]`, `[[param]]`, or `[[...param]]`. */
const DYNAMIC_SEGMENT = /^(\[(?:\.\.\.)?[^\]]+\]|\[\[(?:\.\.\.)?[^\]]+\]\])$/;

export function isDynamicRouteSegment(name: string): boolean {
  return DYNAMIC_SEGMENT.test(name);
}

function isSkippedRouteDir(name: string): boolean {
  return (
    name.startsWith('_') ||
    name.startsWith('@') ||
    (name.startsWith('(') && name.endsWith(')'))
  );
}

/** Direct child directories that are App Router path segments. */
export function listRouteSegmentDirs(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => !isSkippedRouteDir(name))
    .sort();
}

function isRouteGroupDir(name: string): boolean {
  return name.startsWith('(') && name.endsWith(')');
}

/**
 * URL path segments under `dir`, including segments nested in route groups.
 * Group folder names are omitted because they do not appear in the URL.
 */
export function listUrlRouteSegments(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const segments = new Set<string>();
  const queue = [dir];
  while (queue.length > 0) {
    const current = queue.pop();
    if (!current) break;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith('_') || entry.name.startsWith('@')) continue;
      if (isRouteGroupDir(entry.name)) {
        queue.push(path.join(current, entry.name));
        continue;
      }
      segments.add(entry.name);
    }
  }
  return [...segments].sort();
}

/** True when `segment` has a `page.tsx`, including under a route group. */
export function hasUrlRoutePage(slotDir: string, segment: string): boolean {
  if (!fs.existsSync(slotDir)) return false;
  const queue = [slotDir];
  while (queue.length > 0) {
    const current = queue.pop();
    if (!current) break;
    if (fs.existsSync(path.join(current, segment, 'page.tsx'))) return true;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      if (!entry.isDirectory() || !isRouteGroupDir(entry.name)) continue;
      queue.push(path.join(current, entry.name));
    }
  }
  return false;
}

export type FirstLevelDynamicCollision = {
  slot: '@tab' | '@aside';
  tab: string;
  segment: string;
};

/**
 * A concrete tab (`@tab/quests`, `@aside/agreements`, …) with a first-level
 * dynamic child. That child shadows every `@aside/[tab]/*` static drawer.
 */
export function findFirstLevelDynamicCollisions(
  dhoRoot: string,
): FirstLevelDynamicCollision[] {
  const collisions: FirstLevelDynamicCollision[] = [];
  for (const slot of ['@tab', '@aside'] as const) {
    const slotDir = path.join(dhoRoot, slot);
    for (const tab of listRouteSegmentDirs(slotDir)) {
      if (isDynamicRouteSegment(tab)) continue;
      for (const child of listRouteSegmentDirs(path.join(slotDir, tab))) {
        if (isDynamicRouteSegment(child)) {
          collisions.push({ slot, tab, segment: child });
        }
      }
    }
  }
  return collisions;
}

export function listSharedAsideActionSegments(dhoRoot: string): string[] {
  return listRouteSegmentDirs(path.join(dhoRoot, '@aside', '[tab]'));
}

export type ParallelSlotCollision = FirstLevelDynamicCollision & {
  tree: string;
};

/**
 * Same first-level dynamic check for every layout that has `@aside/[tab]`
 * (the shared-drawer catch-all that a concrete `@tab/<tab>/[param]` shadows).
 */
export function findParallelSlotDynamicCollisions(
  appRoot: string,
): ParallelSlotCollision[] {
  const collisions: ParallelSlotCollision[] = [];
  const queue = [appRoot];
  while (queue.length > 0) {
    const dir = queue.pop();
    if (!dir) break;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    const names = new Set(
      entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name),
    );
    if (
      names.has('@aside') &&
      fs.existsSync(path.join(dir, '@aside', '[tab]'))
    ) {
      const rel = path.relative(appRoot, dir) || '.';
      for (const hit of findFirstLevelDynamicCollisions(dir)) {
        collisions.push({ tree: rel, ...hit });
      }
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name === 'node_modules' || entry.name.startsWith('_')) {
        continue;
      }
      queue.push(path.join(dir, entry.name));
    }
  }
  return collisions;
}
