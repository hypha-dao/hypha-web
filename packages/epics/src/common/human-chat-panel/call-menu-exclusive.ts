/**
 * Only one call menu is open at a time (#2597). The bar's own menus close each other through
 * their shared state; the layout picker and the controls are separate components, so they tell
 * each other through the document they live in (the page or the Document PiP window): an opening
 * menu announces itself and every other group closes.
 */
const EVENT = 'hypha-call-menu-open';

export type CallMenuOwner = 'controls' | 'layout' | 'placement' | 'quality';

export function announceCallMenuOpen(
  doc: Document | null | undefined,
  owner: CallMenuOwner,
): void {
  const view = doc?.defaultView;
  if (!doc || !view) return;
  doc.dispatchEvent(new view.CustomEvent(EVENT, { detail: { owner } }));
}

/** Calls `close` when a menu of another owner opens; returns the unsubscribe. */
export function onOtherCallMenuOpen(
  doc: Document | null | undefined,
  owner: CallMenuOwner,
  close: () => void,
): () => void {
  if (!doc) return () => undefined;
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<{ owner: CallMenuOwner }>).detail;
    if (detail?.owner !== owner) close();
  };
  doc.addEventListener(EVENT, listener);
  return () => doc.removeEventListener(EVENT, listener);
}
