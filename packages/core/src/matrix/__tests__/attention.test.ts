import { describe, expect, it } from 'vitest';

import {
  ATTENTION_MAX_AGE_MS,
  attentionEntries,
  emptyAttentionMap,
  parseAttentionMap,
  withMention,
  withResponse,
} from '../attention';

const NOW = Date.UTC(2026, 11, 2, 12);
const R = '!room:hs';

describe('attention map (#2864)', () => {
  it('parses defensively: malformed rooms and entries are skipped', () => {
    expect(parseAttentionMap(null)).toEqual(emptyAttentionMap());
    expect(parseAttentionMap({ rooms: [] })).toEqual(emptyAttentionMap());
    expect(
      parseAttentionMap({
        rooms: {
          [R]: { eventId: '$e', ts: 5 },
          'not-a-room': { eventId: '$e', ts: 5 },
          '!b:hs': { eventId: '', ts: 5 },
          '!c:hs': { eventId: '$e', ts: 'x' },
          '!d:hs': null,
        },
      }),
    ).toEqual({ rooms: { [R]: { eventId: '$e', ts: 5 } } });
  });

  it('a mention adds an entry; a newer one replaces it; an older or replayed one changes nothing', () => {
    const first = withMention(
      emptyAttentionMap(),
      { roomId: R, eventId: '$1', ts: NOW - 10 },
      NOW,
    );
    expect(first).toEqual({
      changed: true,
      map: { rooms: { [R]: { eventId: '$1', ts: NOW - 10 } } },
    });
    expect(
      withMention(first.map, { roomId: R, eventId: '$1', ts: NOW - 10 }, NOW)
        .changed,
    ).toBe(false);
    expect(
      withMention(first.map, { roomId: R, eventId: '$0', ts: NOW - 20 }, NOW)
        .changed,
    ).toBe(false);
    const newer = withMention(
      first.map,
      { roomId: R, eventId: '$2', ts: NOW - 5 },
      NOW,
    );
    expect(newer.map.rooms[R]).toEqual({ eventId: '$2', ts: NOW - 5 });
  });

  it('a mention older than the limit is not recorded', () => {
    const r = withMention(
      emptyAttentionMap(),
      { roomId: R, eventId: '$1', ts: NOW - ATTENTION_MAX_AGE_MS - 1 },
      NOW,
    );
    expect(r).toEqual({ changed: false, map: emptyAttentionMap() });
  });

  it('a response at or after the mention clears it; one replayed from before does not', () => {
    const map = { rooms: { [R]: { eventId: '$m', ts: NOW - 10 } } };
    expect(
      withResponse(map, { roomId: R, eventId: '$r', ts: NOW - 20 }, NOW)
        .changed,
    ).toBe(false);
    expect(
      withResponse(map, { roomId: R, eventId: '$m', ts: NOW }, NOW).changed,
    ).toBe(false);
    expect(
      withResponse(map, { roomId: R, eventId: '$r', ts: NOW - 10 }, NOW),
    ).toEqual({ changed: true, map: emptyAttentionMap() });
    expect(
      withResponse(map, { roomId: '!other:hs', eventId: '$r', ts: NOW }, NOW)
        .changed,
    ).toBe(false);
  });

  it('old entries are dropped on any write and left out of the list', () => {
    const map = {
      rooms: {
        '!old:hs': { eventId: '$o', ts: NOW - ATTENTION_MAX_AGE_MS - 1 },
        [R]: { eventId: '$m', ts: NOW - 10 },
      },
    };
    expect(
      withResponse(map, { roomId: '!x:hs', eventId: '$r', ts: NOW }, NOW),
    ).toEqual({
      changed: true,
      map: { rooms: { [R]: { eventId: '$m', ts: NOW - 10 } } },
    });
    expect(attentionEntries(map, NOW)).toEqual([{ roomId: R, ts: NOW - 10 }]);
  });
});
