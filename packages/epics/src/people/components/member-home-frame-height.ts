import { visualViewportKeyboardInset } from '../../common/human-chat-panel/visual-viewport-keyboard';

/** Below this, the overlap is the Safari toolbar, not the keyboard. */
const KEYBOARD_INSET_MIN_PX = 120;
const MIN_FRAME_PX = 280;
/** Slack for the visual viewport settling back after the keyboard closes. */
const RECOVER_SLACK_PX = 8;

export type HomeFrameMeasure = {
  visualHeight: number;
  visualOffsetTop: number;
  layoutInnerHeight: number;
  /** Distance from the top of the visual viewport to the home frame. */
  frameTop: number;
  tabOffset: number;
  composerFocused: boolean;
};

export type HomeFrameState = {
  /** Visible height last measured while the keyboard was closed. */
  restingVisible: number;
  /** Frame top paired with `restingVisible`. */
  restingFrameTop: number;
  /** The keyboard has opened and the visual viewport may still be stuck short. */
  keyboardSession: boolean;
};

export const INITIAL_HOME_FRAME_STATE: HomeFrameState = {
  restingVisible: 0,
  restingFrameTop: 0,
  keyboardSession: false,
};

/**
 * Height of the home frame so the composer sits on the tab bar.
 *
 * iPhone Safari leaves `visualViewport` short after the keyboard closes, and
 * `100svh` stays at the small viewport when the toolbar collapses. Either one
 * lifts the composer and shows the page background underneath it. While the
 * keyboard is open the frame uses the visible height and does not also reserve
 * the tab bar, which is covered by the keyboard. After the keyboard closes,
 * the frame returns to the height it had before, even if the visual viewport
 * has not recovered yet.
 */
export function memberHomeMobileFrameHeight(
  input: HomeFrameMeasure,
  state: HomeFrameState,
): { height: number | null; state: HomeFrameState } {
  const visual = input.visualHeight;
  if (!Number.isFinite(visual) || visual < MIN_FRAME_PX) {
    return { height: null, state };
  }
  const layout = Number.isFinite(input.layoutInnerHeight)
    ? input.layoutInnerHeight
    : visual;
  const inset = visualViewportKeyboardInset(
    layout,
    visual,
    input.visualOffsetTop,
  );
  const keyboardOpen = input.composerFocused && inset >= KEYBOARD_INSET_MIN_PX;

  let resting = state.restingVisible;
  let restingTop = state.restingFrameTop;
  let session = state.keyboardSession;
  const top = Number.isFinite(input.frameTop) ? Math.max(0, input.frameTop) : 0;
  if (keyboardOpen) {
    session = true;
  } else if (session) {
    if (resting > 0 && visual + RECOVER_SLACK_PX >= resting) {
      session = false;
      resting = visual;
      restingTop = top;
    }
  } else {
    resting = visual;
    restingTop = top;
  }

  const visible = keyboardOpen ? visual : resting > 0 ? resting : visual;
  const frameTop = keyboardOpen ? top : restingTop;
  const tab = keyboardOpen ? 0 : Math.max(0, input.tabOffset);
  const height = Math.round(visible - frameTop - tab);
  const next = {
    restingVisible: resting,
    restingFrameTop: restingTop,
    keyboardSession: session,
  };
  if (height < MIN_FRAME_PX) return { height: null, state: next };
  return { height, state: next };
}
