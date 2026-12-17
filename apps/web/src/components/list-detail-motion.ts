export type SlideKind = 'signal' | 'quest';
export type SlideMotion = 'forward' | 'back' | null;

/** List is 0. A signal or quest page is 1. Tabs on that page stay at 1. */
export function listDetailLayer(kind: SlideKind, pathname: string): 0 | 1 {
  if (kind === 'signal') {
    return /\/coherence\/signal(?:\/|$)/.test(pathname) ? 1 : 0;
  }
  // Create is a full page. Details live under `/quests/quest/`. Shared aside
  // actions (`select-settings-action`, …) stay on the list.
  if (/\/quests\/new(?:\/|$)/.test(pathname)) return 1;
  return /\/quests\/quest(?:\/|$)/.test(pathname) ? 1 : 0;
}

export function listDetailMotion(
  kind: SlideKind,
  fromPath: string,
  toPath: string,
): SlideMotion {
  const from = listDetailLayer(kind, fromPath);
  const to = listDetailLayer(kind, toPath);
  if (from === to) return null;
  return to > from ? 'forward' : 'back';
}
