/**
 * Only one call menu is open at a time (#2597). The bar's own menus close each other through
 * their shared state; the layout picker, the placement and quality menus and the controls are
 * separate components, so an opening menu announces itself here and every other group closes.
 *
 * The channel lives in this module, not in a document: the Document PiP window runs in the
 * page's JavaScript realm, and a menu that stays open while the dock moves between the page and
 * the PiP must still hear the others.
 */
export type CallMenuOwner = 'controls' | 'layout' | 'placement' | 'quality';

type Listener = (owner: CallMenuOwner) => void;

const listeners = new Set<Listener>();

export function announceCallMenuOpen(owner: CallMenuOwner): void {
  for (const listener of [...listeners]) listener(owner);
}

/** Calls `close` when a menu of another owner opens; returns the unsubscribe. */
export function onOtherCallMenuOpen(
  owner: CallMenuOwner,
  close: () => void,
): () => void {
  const listener: Listener = (opened) => {
    if (opened !== owner) close();
  };
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
