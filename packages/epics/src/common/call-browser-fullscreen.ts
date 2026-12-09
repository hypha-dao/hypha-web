/**
 * #2740 milestone 1: real (browser) fullscreen for the maximized call dock.
 *
 * The page root goes fullscreen, not the dock element: dialogs (share takeover,
 * room switch, AlertDialog), toasts and the remote audio sinks portal into
 * `document.body`, and anything outside the fullscreen element is not shown.
 * While the page is fullscreen the maximized dock covers the whole viewport, so
 * the member still sees only the call and its controls.
 */

/** Feature detection only: no user-agent checks. */
export function isCallBrowserFullscreenSupported(
  doc: Pick<Document, 'fullscreenEnabled' | 'documentElement'> | undefined,
): boolean {
  if (!doc) return false;
  return (
    doc.fullscreenEnabled === true &&
    typeof doc.documentElement?.requestFullscreen === 'function'
  );
}

/**
 * Chrome leaves fullscreen when the member switches tabs, and fires
 * `fullscreenchange` *before* `visibilitychange` (measured on Chrome 158: ~5 ms
 * apart). An exit followed by the page hiding within this window was caused by
 * the tab switch, not by the member (Esc, the browser's exit control). Short on
 * purpose: after Esc the call waits this long before going back to the view the
 * member came from.
 */
export const CALL_FULLSCREEN_HIDDEN_EXIT_WINDOW_MS = 250;

/**
 * Browser fullscreen only makes sense while the call is shown maximized in this
 * page. Anything else (minimize, a share start that docks the call, the PiP, the
 * call ending) leaves it.
 */
export function shouldKeepCallBrowserFullscreen({
  dockMaximized,
  inDocumentPip,
  callVisible,
}: {
  dockMaximized: boolean;
  inDocumentPip: boolean;
  callVisible: boolean;
}): boolean {
  return dockMaximized && !inDocumentPip && callVisible;
}

/** Marks controls whose own click decides the view, so an armed re-entry skips them. */
export const CALL_FULLSCREEN_REARM_SKIP_ATTR =
  'data-call-fullscreen-rearm-skip';

/**
 * After a tab switch dropped fullscreen, the next click or key press in the page
 * re-enters it (a fresh user activation is required). Not for Escape (it does not
 * grant activation and means "out"), modifier-only presses, or the view controls.
 */
export function shouldRearmCallFullscreenOnInput(input: {
  kind: 'click' | 'keydown';
  key?: string;
  skipTarget: boolean;
}): boolean {
  if (input.skipTarget) return false;
  if (input.kind === 'click') return true;
  const key = input.key ?? '';
  if (key === 'Escape') return false;
  if (
    key === 'Shift' ||
    key === 'Control' ||
    key === 'Alt' ||
    key === 'Meta' ||
    key === 'Tab'
  ) {
    return false;
  }
  return key.length > 0;
}
