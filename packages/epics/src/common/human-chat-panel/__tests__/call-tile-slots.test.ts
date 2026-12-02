import { describe, expect, it } from 'vitest';
import {
  INITIAL_TILE_SLOTS,
  TILE_SLOT_GRACE_MS,
  reduceTileSlots,
  tileSlotKeys,
  type SlotParticipant,
  type TileSlotsState,
} from '../call-tile-slots';

const T0 = 1_700_000_000_000;

const ana = (tab = 't1', hasFeed = true): SlotParticipant => ({
  identity: `@ana:hypha.test:${tab}`,
  userId: '@ana:hypha.test',
  hasFeed,
});
const ben = (tab = 't1', hasFeed = true): SlotParticipant => ({
  identity: `@ben:hypha.test:${tab}`,
  userId: '@ben:hypha.test',
  hasFeed,
});

function step(
  prev: TileSlotsState,
  participants: SlotParticipant[],
  roster: string[] | null,
  now: number,
) {
  return reduceTileSlots(prev, { participants, rosterUserIds: roster, now });
}

const ROSTER = ['@ana:hypha.test', '@ben:hypha.test'];

describe('reduceTileSlots', () => {
  it('gives each participant a slot and keeps it while the identity stays', () => {
    const first = step(INITIAL_TILE_SLOTS, [ana(), ben()], ROSTER, T0);
    expect(first.slots).toHaveLength(2);
    const second = step(first, [ben(), ana()], ROSTER, T0 + 1000);
    // order of the input does not move a slot: same keys in the same order
    expect(tileSlotKeys(second)).toEqual(tileSlotKeys(first));
    expect(second.slots[0]?.identity).toBe(ana().identity);
  });

  it('a new participant is appended and never renames the others', () => {
    const first = step(INITIAL_TILE_SLOTS, [ana()], ROSTER, T0);
    const second = step(first, [ana(), ben()], ROSTER, T0 + 1);
    expect(second.slots[0]?.key).toBe(first.slots[0]?.key);
    expect(second.slots).toHaveLength(2);
    expect(second.slots[1]?.key).not.toBe(first.slots[0]?.key);
  });

  it('a returning user with a new identity takes over the vacant slot within the grace', () => {
    const first = step(INITIAL_TILE_SLOTS, [ana('t1'), ben()], ROSTER, T0);
    const anaKey = first.slots[0]!.key;
    // ana drops out (full reconnect), still listed by the room state
    const gone = step(first, [ben()], ROSTER, T0 + 1000);
    expect(gone.slots).toHaveLength(2);
    expect(gone.slots[0]?.hasFeed).toBe(false);
    // ...and comes back at the very end of the grace with a new identity
    const back = step(
      gone,
      [ben(), ana('t2')],
      ROSTER,
      T0 + 1000 + TILE_SLOT_GRACE_MS,
    );
    expect(back.slots).toHaveLength(2);
    expect(back.slots[0]?.key).toBe(anaKey);
    expect(back.slots[0]?.identity).toBe(ana('t2').identity);
    expect(back.slots[0]?.hasFeed).toBe(true);
  });

  it('a user back after the grace gets a new slot, and the old one is gone', () => {
    const first = step(INITIAL_TILE_SLOTS, [ana('t1'), ben()], ROSTER, T0);
    const anaKey = first.slots[0]!.key;
    const gone = step(first, [ben()], ROSTER, T0 + 1000);
    const late = step(
      gone,
      [ben(), ana('t2')],
      ROSTER,
      T0 + 1000 + TILE_SLOT_GRACE_MS + 1,
    );
    expect(late.slots).toHaveLength(2);
    expect(late.slots.map((s) => s.key)).not.toContain(anaKey);
  });

  it('removes a vacant slot at once when the roster no longer lists the user', () => {
    const first = step(INITIAL_TILE_SLOTS, [ana(), ben()], ROSTER, T0);
    const gone = step(first, [ben()], ['@ben:hypha.test'], T0 + 1);
    expect(gone.slots.map((s) => s.userId)).toEqual(['@ben:hypha.test']);
  });

  it('keeps a vacant slot until the grace ends while the roster still lists the user, then drops it without a ghost placeholder', () => {
    const first = step(INITIAL_TILE_SLOTS, [ana(), ben()], ROSTER, T0);
    const vacated = step(first, [ben()], ROSTER, T0 + 10);
    expect(vacated.slots).toHaveLength(2);
    const stillHeld = step(
      vacated,
      [ben()],
      ROSTER,
      T0 + 10 + TILE_SLOT_GRACE_MS,
    );
    expect(stillHeld.slots).toHaveLength(2);
    const expired = step(
      stillHeld,
      [ben()],
      ROSTER,
      T0 + 10 + TILE_SLOT_GRACE_MS + 1,
    );
    expect(expired.slots.map((s) => s.userId)).toEqual(['@ben:hypha.test']);
    // a stale roster does not bring the ghost back on the next update
    const later = step(expired, [ben()], ROSTER, T0 + 60_000);
    expect(later.slots.map((s) => s.userId)).toEqual(['@ben:hypha.test']);
    // once the user is back the suppression ends: leaving again is held for the grace again
    const back = step(later, [ben(), ana('t3')], ROSTER, T0 + 61_000);
    expect(back.slots).toHaveLength(2);
    const leftAgain = step(back, [ben()], ROSTER, T0 + 62_000);
    expect(leftAgain.slots).toHaveLength(2);
  });

  it('a roster-only placeholder becomes the real tile in the same slot', () => {
    const first = step(INITIAL_TILE_SLOTS, [ana()], ROSTER, T0);
    const placeholder = first.slots.find((s) => s.userId === '@ben:hypha.test');
    expect(placeholder).toMatchObject({ identity: null, hasFeed: false });
    const second = step(first, [ana(), ben()], ROSTER, T0 + 5);
    expect(second.slots).toHaveLength(2);
    const real = second.slots.find((s) => s.userId === '@ben:hypha.test');
    expect(real?.key).toBe(placeholder?.key);
    expect(real).toMatchObject({ identity: ben().identity, hasFeed: true });
  });

  it('a participant without a feed yet keeps its slot when the feed arrives', () => {
    const first = step(INITIAL_TILE_SLOTS, [ana('t1', false)], ROSTER, T0);
    const second = step(first, [ana('t1', true)], ROSTER, T0 + 1);
    expect(second.slots[0]?.key).toBe(first.slots[0]?.key);
    expect(second.slots[0]?.hasFeed).toBe(true);
  });

  it('two sessions of one user get two slots, and each keeps its own across a reconnect', () => {
    const roster = ['@ana:hypha.test'];
    const first = step(INITIAL_TILE_SLOTS, [ana('t1'), ana('t2')], roster, T0);
    expect(first.slots).toHaveLength(2);
    const [k1, k2] = tileSlotKeys(first);
    // the first session reconnects with a new identity; the second one stays
    const back = step(first, [ana('t9'), ana('t2')], roster, T0 + 2000);
    expect(back.slots).toHaveLength(2);
    expect(back.slots.find((s) => s.key === k1)?.identity).toBe(
      ana('t9').identity,
    );
    expect(back.slots.find((s) => s.key === k2)?.identity).toBe(
      ana('t2').identity,
    );
  });

  it('never merges participants that have no user id', () => {
    const noUser = (identity: string): SlotParticipant => ({
      identity,
      userId: '',
      hasFeed: true,
    });
    const first = step(INITIAL_TILE_SLOTS, [noUser('x'), noUser('y')], [], T0);
    expect(first.slots).toHaveLength(2);
    const second = step(first, [noUser('z')], [], T0 + 1);
    // not in the roster: the vacated slots go at once, the newcomer is a fresh slot
    expect(second.slots).toHaveLength(1);
    expect(second.slots[0]?.identity).toBe('z');
  });

  it('is a pure function: the previous state is not mutated', () => {
    const first = step(INITIAL_TILE_SLOTS, [ana(), ben()], ROSTER, T0);
    const snapshot = JSON.stringify(first);
    step(first, [ben('t2')], ROSTER, T0 + 100);
    expect(JSON.stringify(first)).toBe(snapshot);
  });

  it('an unknown roster keeps a vacant slot for the grace, an empty roster drops it at once', () => {
    const first = step(INITIAL_TILE_SLOTS, [ana(), ben()], null, T0);
    const anaKey = first.slots[0]!.key;
    const unknown = step(first, [ben()], null, T0 + 1000);
    expect(unknown.slots.map((slot) => slot.key)).toContain(anaKey);
    expect(unknown.slots.find((slot) => slot.key === anaKey)?.vacantSince).toBe(
      T0 + 1000,
    );
    // ana returns within the grace with a new identity: same slot
    const back = step(unknown, [ben(), ana('t2')], null, T0 + 5000);
    expect(back.slots[0]?.key).toBe(anaKey);
    // ...and after the grace without a return the slot is gone
    const late = step(
      unknown,
      [ben()],
      null,
      T0 + 1000 + TILE_SLOT_GRACE_MS + 1,
    );
    expect(late.slots.map((slot) => slot.key)).not.toContain(anaKey);
    // a known, empty roster drops it at once
    const empty = step(first, [ben()], [], T0 + 1000);
    expect(empty.slots.map((slot) => slot.key)).not.toContain(anaKey);
  });

  it('an unknown roster makes no placeholder and keeps no stale one', () => {
    const known = step(INITIAL_TILE_SLOTS, [ana()], ROSTER, T0);
    expect(known.slots.some((slot) => slot.identity === null)).toBe(true);
    const unknown = step(known, [ana()], null, T0 + 10);
    expect(unknown.slots).toHaveLength(1);
    expect(unknown.slots[0]?.identity).toBe(ana().identity);
    const fresh = step(INITIAL_TILE_SLOTS, [ana()], null, T0);
    expect(fresh.slots).toHaveLength(1);
  });

  it('checks the deadline before matching: the same identity back after the grace gets a fresh slot', () => {
    const first = step(INITIAL_TILE_SLOTS, [ana('t1'), ben()], ROSTER, T0);
    const anaKey = first.slots[0]!.key;
    const gone = step(first, [ben()], ROSTER, T0 + 1000);
    // inside the grace the exact identity keeps its slot
    const inside = step(
      gone,
      [ben(), ana('t1')],
      ROSTER,
      T0 + 1000 + TILE_SLOT_GRACE_MS,
    );
    expect(inside.slots[0]?.key).toBe(anaKey);
    // the reducer did not run at the deadline: the late return still gets a new slot
    const late = step(
      gone,
      [ben(), ana('t1')],
      ROSTER,
      T0 + 1000 + TILE_SLOT_GRACE_MS + 1,
    );
    const anaSlot = late.slots.find(
      (slot) => slot.identity === ana('t1').identity,
    );
    expect(anaSlot).toBeDefined();
    expect(anaSlot!.key).not.toBe(anaKey);
    expect(late.slots.map((slot) => slot.key)).not.toContain(anaKey);
  });
});
