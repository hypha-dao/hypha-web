import { describe, expect, it } from 'vitest';

import {
  MESSAGE_LONG_PRESS_MS,
  MESSAGE_LONG_PRESS_SLOP_PX,
  messageLongPressCancelledByMove,
  messageLongPressIgnoresTarget,
} from '../message-long-press';

describe('message long press', () => {
  it('waits long enough to be a hold, and ignores a small finger drift', () => {
    expect(MESSAGE_LONG_PRESS_MS).toBeGreaterThanOrEqual(400);
    expect(MESSAGE_LONG_PRESS_MS).toBeLessThanOrEqual(600);
    expect(messageLongPressCancelledByMove(0, 0)).toBe(false);
    expect(
      messageLongPressCancelledByMove(MESSAGE_LONG_PRESS_SLOP_PX - 1, 0),
    ).toBe(false);
  });

  it('cancels once the finger moves far enough to be a scroll', () => {
    expect(
      messageLongPressCancelledByMove(MESSAGE_LONG_PRESS_SLOP_PX + 1, 0),
    ).toBe(true);
    expect(
      messageLongPressCancelledByMove(0, -(MESSAGE_LONG_PRESS_SLOP_PX + 1)),
    ).toBe(true);
  });

  it('does not treat a missing target as a message hold', () => {
    expect(messageLongPressIgnoresTarget(null)).toBe(true);
  });
});
