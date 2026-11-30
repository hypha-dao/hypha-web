/**
 * #2740 milestone 2: automatic picture-in-picture.
 *
 * Chrome (desktop, 120+) opens a Document PiP without a click when the member
 * switches to another tab, if the page registered a media session handler for
 * `enterpictureinpicture`, is capturing the camera or microphone, and the site
 * setting "automatic picture-in-picture" (on by default) allows it. Chrome closes
 * that window itself when the member comes back to the tab.
 * https://developer.chrome.com/blog/automatic-picture-in-picture
 */

/**
 * Where automatic PiP is available, calls start docked and the PiP opens when the
 * member leaves the tab (Ger, 2026-11-29). One switch to turn that off if automatic
 * PiP turns out not to open in practice: the call-start PiP then comes back.
 */
export const CALL_START_DOCKED_WHERE_AUTO_PIP = true;

type MediaSessionLike = {
  setActionHandler: (action: string, handler: (() => void) | null) => void;
};

/**
 * Feature detection only. A browser that does not know the action throws a
 * `TypeError` from `setActionHandler` (measured: Chrome 158 / Chromium 136 accept
 * it, an unknown action throws). A yes here does not guarantee the PiP opens: the
 * browser also needs camera or microphone capture and the site setting.
 */
export function isCallAutoPipSupported(env: {
  mediaSession?: MediaSessionLike | null;
  documentPictureInPicture?: { requestWindow?: unknown } | null;
}): boolean {
  if (typeof env.documentPictureInPicture?.requestWindow !== 'function') {
    return false;
  }
  const session = env.mediaSession;
  if (!session || typeof session.setActionHandler !== 'function') return false;
  try {
    session.setActionHandler('enterpictureinpicture', () => undefined);
    session.setActionHandler('enterpictureinpicture', null);
    return true;
  } catch {
    return false;
  }
}

/** The call-start PiP opens unless the call starts docked (automatic PiP takes over). */
export function shouldOpenPipOnCallStart({
  autoPipSupported,
  startDockedWhereAutoPip = CALL_START_DOCKED_WHERE_AUTO_PIP,
}: {
  autoPipSupported: boolean;
  startDockedWhereAutoPip?: boolean;
}): boolean {
  return !(autoPipSupported && startDockedWhereAutoPip);
}

/**
 * Chrome closes an automatically opened PiP when the member returns to the tab. A
 * PiP that closes within this time after the page became visible closed for that
 * reason, not because the member dismissed it.
 */
export const CALL_PIP_RETURN_CLOSE_WINDOW_MS = 1500;

export type CallPipCloseReason = 'dismissed' | 'returned-to-tab';

/**
 * Why a PiP closed when it was not our own code or button: the browser's close
 * control (a dismissal, kept for the rest of the call), or Chrome closing the
 * automatic PiP because the member came back (not a dismissal). Chrome only
 * closes a window that automatic PiP opened, so any other window is a dismissal.
 */
export function classifyCallPipClose({
  closedAt,
  openedAutomatically,
  pageVisible,
  pageVisibleSince,
  windowMs = CALL_PIP_RETURN_CLOSE_WINDOW_MS,
}: {
  closedAt: number;
  openedAutomatically: boolean;
  pageVisible: boolean;
  pageVisibleSince: number | null;
  windowMs?: number;
}): CallPipCloseReason {
  if (!openedAutomatically) return 'dismissed';
  if (!pageVisible || pageVisibleSince == null) return 'dismissed';
  const delta = closedAt - pageVisibleSince;
  return delta >= 0 && delta <= windowMs ? 'returned-to-tab' : 'dismissed';
}

/**
 * #2740 share start: the PiP opens in the share click before the picker, which
 * consumes the click's activation. Chrome shows the picker anyway (measured on
 * Chrome 158; the reverse order makes the opening PiP dismiss the picker). A
 * browser that needs the activation for the picker refuses the share with
 * `InvalidStateError` (Screen Capture spec), unlike a cancelled picker
 * (`NotAllowedError`). That answer is the only reliable signal: no API says
 * beforehand whether the picker needs the click.
 */
export function isSharePickerNeedsClickError(errorName: string): boolean {
  return errorName === 'InvalidStateError';
}
