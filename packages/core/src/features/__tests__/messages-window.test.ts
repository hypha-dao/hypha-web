import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOOKBACK_HOURS,
  isInWindow,
  resolveTimeWindow,
} from '../messages/window';
import { messagesChatKind } from '../messages/classify';
import { HYPHA_ROOM_TYPES } from '../../matrix/room-types';

const NOW = Date.parse('2026-12-27T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;

describe('resolveTimeWindow', () => {
  it('defaults to the last 24 hours when neither since nor lookback is set', () => {
    expect(resolveTimeWindow({}, NOW)).toEqual({
      sinceMs: NOW - DEFAULT_LOOKBACK_HOURS * HOUR,
      untilMs: NOW,
    });
  });

  it('uses since as the lower bound when no lookback is set', () => {
    const since = new Date(NOW - 2 * HOUR);
    expect(resolveTimeWindow({ since }, NOW)).toEqual({
      sinceMs: since.getTime(),
      untilMs: NOW,
    });
  });

  it('uses lookbackHours for the last N hours', () => {
    expect(resolveTimeWindow({ lookbackHours: 1 }, NOW)).toEqual({
      sinceMs: NOW - HOUR,
      untilMs: NOW,
    });
  });

  it('intersects since and lookback: the later lower bound wins', () => {
    const since = new Date(NOW - HOUR);
    expect(resolveTimeWindow({ since, lookbackHours: 24 }, NOW).sinceMs).toBe(
      since.getTime(),
    );
    expect(
      resolveTimeWindow(
        { since: new Date(NOW - 48 * HOUR), lookbackHours: 1 },
        NOW,
      ).sinceMs,
    ).toBe(NOW - HOUR);
  });

  it('caps the window with until', () => {
    const until = new Date(NOW - HOUR);
    expect(resolveTimeWindow({ lookbackHours: 24, until }, NOW)).toEqual({
      sinceMs: NOW - 24 * HOUR,
      untilMs: until.getTime(),
    });
  });

  it('clamps a future until to now and keeps an explicit past until', () => {
    expect(
      resolveTimeWindow({ until: new Date(NOW + HOUR) }, NOW).untilMs,
    ).toBe(NOW);
    expect(
      resolveTimeWindow({ until: new Date(NOW - HOUR) }, NOW).untilMs,
    ).toBe(NOW - HOUR);
  });

  it('treats a sent time on the bounds as inside', () => {
    const window = resolveTimeWindow({ lookbackHours: 1 }, NOW);
    expect(isInWindow(window.sinceMs, window)).toBe(true);
    expect(isInWindow(window.untilMs, window)).toBe(true);
    expect(isInWindow(window.sinceMs - 1, window)).toBe(false);
    expect(isInWindow(window.untilMs + 1, window)).toBe(false);
  });
});

describe('messagesChatKind', () => {
  it('keeps typed DMs and groups, and untyped 3-person rooms as groups', () => {
    expect(messagesChatKind(HYPHA_ROOM_TYPES.dm, 2)).toBe('dm');
    expect(messagesChatKind(HYPHA_ROOM_TYPES.group, 1)).toBe('group');
    expect(messagesChatKind(null, 3)).toBe('group');
  });

  it('drops untyped 1:1s and every other Hypha room type', () => {
    expect(messagesChatKind(null, 2)).toBeNull();
    expect(messagesChatKind(HYPHA_ROOM_TYPES.signal, 4)).toBeNull();
    expect(messagesChatKind(HYPHA_ROOM_TYPES.space, 10)).toBeNull();
    expect(messagesChatKind(HYPHA_ROOM_TYPES.context, 3)).toBeNull();
  });
});
