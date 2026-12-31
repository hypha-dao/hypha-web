import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createProposalDraftAutosave,
  PROPOSAL_DRAFT_AUTOSAVE_MS,
  PROPOSAL_DRAFT_REFUSALS_MAX,
  PROPOSAL_DRAFT_REMOVE_ATTEMPTS,
  PROPOSAL_DRAFT_RETRY_MS,
  PROPOSAL_DRAFT_SAVE_RETRIES,
  type DraftSaveReply,
  type ProposalDraftSaveState,
  type ProposalDraftTransport,
} from '../autosave';

type Deferred<T> = { promise: Promise<T>; resolve(value: T): void };
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/**
 * A server that keeps drafts by id, and records every request in order. Like the real one, it
 * stamps each save with a new time and replaces a draft only when the save names the time of
 * the save before it.
 */
function fakeServer() {
  const drafts = new Map<number, Record<string, unknown>>();
  const savedAt = new Map<number, string>();
  const requests: string[] = [];
  /** The `expectedUpdatedAt` of each update, in order. */
  const expected: (string | null)[] = [];
  let clock = Date.UTC(2026, 11, 1);
  const stamp = (id: number) => {
    clock += 1_000;
    const at = new Date(clock).toISOString();
    savedAt.set(id, at);
    return at;
  };
  let nextId = 1;
  let hold: Deferred<void> | null = null;
  let failWith: number | null = null;
  let throwNext = false;
  let failRemovals = 0;

  const gate = async () => {
    if (hold) await hold.promise;
    if (throwNext) {
      throwNext = false;
      throw new Error('network');
    }
  };

  const transport: ProposalDraftTransport = {
    create: vi.fn(async (payload, { keepalive }): Promise<DraftSaveReply> => {
      requests.push(`create${keepalive ? ':keepalive' : ''}`);
      await gate();
      if (failWith !== null) return { ok: false, status: failWith };
      const id = nextId++;
      drafts.set(id, payload);
      return { ok: true, id, updatedAt: stamp(id) };
    }),
    update: vi.fn(
      async (
        id,
        payload,
        { keepalive, expectedUpdatedAt },
      ): Promise<DraftSaveReply> => {
        requests.push(`update:${id}${keepalive ? ':keepalive' : ''}`);
        expected.push(expectedUpdatedAt);
        await gate();
        if (failWith !== null) return { ok: false, status: failWith };
        if (!drafts.has(id)) return { ok: false, status: 404 };
        if (
          expectedUpdatedAt !== null &&
          expectedUpdatedAt !== savedAt.get(id)
        ) {
          return { ok: false, status: 409 };
        }
        drafts.set(id, payload);
        return { ok: true, id, updatedAt: stamp(id) };
      },
    ),
    remove: vi.fn(async (id, { keepalive }) => {
      requests.push(`remove:${id}${keepalive ? ':keepalive' : ''}`);
      await gate();
      if (failRemovals > 0) {
        failRemovals -= 1;
        return false;
      }
      drafts.delete(id);
      savedAt.delete(id);
      return true;
    }),
  };

  return {
    transport,
    drafts,
    requests,
    expected,
    savedAt: (id: number) => savedAt.get(id) ?? null,
    seed(id: number, payload: Record<string, unknown>) {
      drafts.set(id, payload);
      nextId = Math.max(nextId, id + 1);
      return stamp(id);
    },
    /** The draft is saved from somewhere else: another tab, or an AI app. */
    saveElsewhere(id: number, payload: Record<string, unknown>) {
      drafts.set(id, payload);
      return stamp(id);
    },
    holdRequests() {
      hold = deferred<void>();
    },
    release() {
      hold?.resolve();
      hold = null;
    },
    failWith(status: number | null) {
      failWith = status;
    },
    throwOnce() {
      throwNext = true;
    },
    failRemovals(times: number) {
      failRemovals = times;
    },
  };
}

function setup(
  over: {
    initialDraftId?: number | null;
    initialPayload?: Record<string, unknown>;
  } = {},
) {
  const server = fakeServer();
  const statuses: ProposalDraftSaveState[] = [];
  const draftIds: (number | null)[] = [];
  const initialPayload = over.initialPayload ?? { title: '' };
  const initialUpdatedAt = over.initialDraftId
    ? server.seed(over.initialDraftId, initialPayload)
    : null;
  const autosave = createProposalDraftAutosave({
    transport: server.transport,
    initialDraftId: over.initialDraftId ?? null,
    initialUpdatedAt,
    initialPayload,
    onStatus: (status) => statuses.push(status),
    onDraftId: (id) => draftIds.push(id),
  });
  return { server, autosave, statuses, draftIds, initialPayload };
}

const wait = (ms = PROPOSAL_DRAFT_AUTOSAVE_MS) =>
  vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('proposal draft autosave: when a draft is made', () => {
  it('an untouched form gets no draft, however long it stays open', async () => {
    const { server, autosave, statuses } = setup();
    await wait(60_000);
    await autosave.flush();
    expect(server.requests).toEqual([]);
    expect(statuses).toEqual([]);
    expect(autosave.draftId()).toBeNull();
  });

  it('values the form fills in by itself are not saved', async () => {
    const { server, autosave } = setup();
    autosave.change({ title: '', seller: '0xabc' });
    autosave.change({ title: 'Generated title', seller: '0xabc' });
    await wait(60_000);
    await autosave.flush({ keepalive: true });
    expect(server.requests).toEqual([]);
  });

  it('touching the form without changing anything saves nothing', async () => {
    const { server, autosave } = setup();
    autosave.change({ title: '', seller: '0xabc' });
    autosave.touch({ title: '', seller: '0xabc' });
    autosave.change({ title: '', seller: '0xabc' });
    await wait(60_000);
    expect(server.requests).toEqual([]);
  });

  it('the first change the person makes creates the draft, with everything the form holds', async () => {
    const { server, autosave, statuses, draftIds } = setup();
    autosave.change({ title: '', seller: '0xabc' });
    autosave.touch({ title: '', seller: '0xabc' });
    autosave.change({ title: 'F', seller: '0xabc' });
    await wait();
    expect(server.requests).toEqual(['create']);
    expect(server.drafts.get(1)).toEqual({ title: 'F', seller: '0xabc' });
    expect(autosave.draftId()).toBe(1);
    expect(draftIds).toEqual([1]);
    expect(statuses).toEqual(['saving', 'saved']);
  });

  it('only the first touch sets what counts as unchanged', async () => {
    const { server, autosave } = setup();
    autosave.touch({ title: '' });
    autosave.change({ title: 'Fund' });
    // A later touch must not hide the change that is waiting.
    autosave.touch({ title: 'Fund' });
    await wait();
    expect(server.requests).toEqual(['create']);
  });
});

describe('proposal draft autosave: debounce and order', () => {
  it('waits for a pause, then saves the latest values once', async () => {
    const { server, autosave } = setup();
    autosave.touch({ title: '' });
    autosave.change({ title: 'F' });
    await wait(PROPOSAL_DRAFT_AUTOSAVE_MS - 1);
    autosave.change({ title: 'Fu' });
    await wait(PROPOSAL_DRAFT_AUTOSAVE_MS - 1);
    expect(server.requests).toEqual([]);
    autosave.change({ title: 'Fund' });
    await wait();
    expect(server.requests).toEqual(['create']);
    expect(server.drafts.get(1)).toEqual({ title: 'Fund' });
  });

  it('creates the draft once: a change made while the create is in flight updates that draft', async () => {
    const { server, autosave, draftIds } = setup();
    autosave.touch({ title: '' });
    autosave.change({ title: 'Fund' });
    server.holdRequests();
    await wait();
    expect(server.requests).toEqual(['create']);

    // The create has not answered yet; the person keeps typing and the debounce fires again.
    autosave.change({ title: 'Fund the garden' });
    await wait();
    autosave.change({ title: 'Fund the garden now' });
    await wait();
    expect(server.requests).toEqual(['create']);

    server.release();
    await wait(0);
    await autosave.flush();
    expect(server.requests).toEqual(['create', 'update:1']);
    expect(server.drafts.size).toBe(1);
    expect(server.drafts.get(1)).toEqual({ title: 'Fund the garden now' });
    expect(draftIds).toEqual([1]);
  });

  it('does not send content that is already saved', async () => {
    const { server, autosave } = setup();
    autosave.touch({ title: '' });
    autosave.change({ title: 'Fund' });
    await wait();
    autosave.change({ title: 'Fund!' });
    autosave.change({ title: 'Fund' });
    await wait();
    // The same content in another key order is the same content.
    autosave.change({ title: 'Fund' });
    await wait();
    expect(server.requests).toEqual(['create']);
  });

  it('later changes update the same draft', async () => {
    const { server, autosave } = setup();
    autosave.touch({ title: '' });
    autosave.change({ title: 'A' });
    await wait();
    autosave.change({ title: 'AB' });
    await wait();
    autosave.change({ title: 'ABC' });
    await wait();
    expect(server.requests).toEqual(['create', 'update:1', 'update:1']);
    expect(server.drafts.size).toBe(1);
  });

  it('two forms mounted one after the other (strict mode) make one draft at most', async () => {
    const server = fakeServer();
    const make = () =>
      createProposalDraftAutosave({
        transport: server.transport,
        initialDraftId: null,
        initialPayload: { title: '' },
      });
    // Mount, unmount, mount again: the first is flushed and dropped before anyone typed.
    const first = make();
    await first.flush({ keepalive: true });
    first.dispose();
    const second = make();
    second.touch({ title: '' });
    second.change({ title: 'Fund' });
    await wait();
    expect(server.requests).toEqual(['create']);
    expect(server.drafts.size).toBe(1);
  });
});

describe('proposal draft autosave: a resumed draft', () => {
  it('opening a draft does not write it again', async () => {
    const { server, autosave } = setup({
      initialDraftId: 7,
      initialPayload: { title: 'Fund' },
    });
    // The form settles on its own after it opens.
    autosave.change({ title: 'Fund', seller: '0xabc' });
    await wait(60_000);
    await autosave.flush({ keepalive: true });
    expect(server.requests).toEqual([]);
  });

  it('a change updates that draft and never creates another', async () => {
    const { server, autosave, draftIds } = setup({
      initialDraftId: 7,
      initialPayload: { title: 'Fund' },
    });
    autosave.touch({ title: 'Fund' });
    autosave.change({ title: 'Fund the garden' });
    await wait();
    expect(server.requests).toEqual(['update:7']);
    expect(server.drafts.get(7)).toEqual({ title: 'Fund the garden' });
    expect(draftIds).toEqual([]);
  });

  it('a draft deleted elsewhere is started again as a new one', async () => {
    const { server, autosave, draftIds } = setup({
      initialDraftId: 7,
      initialPayload: { title: 'Fund' },
    });
    server.drafts.delete(7);
    autosave.touch({ title: 'Fund' });
    autosave.change({ title: 'Fund the garden' });
    await wait();
    expect(server.requests).toEqual(['update:7', 'create']);
    expect(autosave.draftId()).toBe(8);
    expect(draftIds).toEqual([null, 8]);
    expect(server.drafts.get(8)).toEqual({ title: 'Fund the garden' });
  });
});

describe('proposal draft autosave: each save builds on the one before', () => {
  it('every update sends the time of the save before it', async () => {
    const { server, autosave } = setup();
    autosave.touch({ title: '' });
    autosave.change({ title: 'A' });
    await wait();
    const created = server.savedAt(1);
    autosave.change({ title: 'AB' });
    await wait();
    const second = server.savedAt(1);
    autosave.change({ title: 'ABC' });
    await wait();
    expect(server.requests).toEqual(['create', 'update:1', 'update:1']);
    expect(created).not.toBeNull();
    expect(second).not.toBe(created);
    expect(server.expected).toEqual([created, second]);
    expect(server.drafts.get(1)).toEqual({ title: 'ABC' });
  });

  it('the first update of a resumed draft sends the time it was loaded with', async () => {
    const { server, autosave } = setup({
      initialDraftId: 7,
      initialPayload: { title: 'Fund' },
    });
    const loaded = server.savedAt(7);
    autosave.touch({ title: 'Fund' });
    autosave.change({ title: 'Fund the garden' });
    await wait();
    const afterFirst = server.savedAt(7);
    autosave.change({ title: 'Fund the garden now' });
    await wait();
    expect(server.expected).toEqual([loaded, afterFirst]);
  });

  it('a save made while another is in flight builds on that one', async () => {
    const { server, autosave } = setup();
    autosave.touch({ title: '' });
    autosave.change({ title: 'Fund' });
    server.holdRequests();
    await wait();
    autosave.change({ title: 'Fund the garden' });
    await wait();
    server.release();
    await wait(0);
    await autosave.flush();
    expect(server.requests).toEqual(['create', 'update:1']);
    expect(server.expected).toHaveLength(1);
    expect(server.expected[0]).not.toBeNull();
    expect(server.drafts.get(1)).toEqual({ title: 'Fund the garden' });
  });

  it('a draft started again after it was deleted elsewhere builds on its own first save', async () => {
    const { server, autosave } = setup({
      initialDraftId: 7,
      initialPayload: { title: 'Fund' },
    });
    server.drafts.delete(7);
    autosave.touch({ title: 'Fund' });
    autosave.change({ title: 'Fund the garden' });
    await wait();
    const created = server.savedAt(8);
    autosave.change({ title: 'Fund the garden now' });
    await wait();
    expect(server.requests).toEqual(['update:7', 'create', 'update:8']);
    expect(server.expected[1]).toBe(created);
  });
});

describe('proposal draft autosave: the draft was saved somewhere else', () => {
  function staleForm() {
    const made = setup({
      initialDraftId: 7,
      initialPayload: { title: 'Fund' },
    });
    // Another tab (or an AI app) saves the draft while this form is open.
    made.server.saveElsewhere(7, { title: 'Saved in another tab' });
    made.autosave.touch({ title: 'Fund' });
    made.autosave.change({ title: 'Older text from this form' });
    return made;
  }

  it('the stale save is refused and the newer draft stays as it is', async () => {
    const { server, statuses } = staleForm();
    await wait();
    expect(server.requests).toEqual(['update:7']);
    expect(server.drafts.get(7)).toEqual({ title: 'Saved in another tab' });
    expect(statuses).toEqual(['saving', 'error']);
  });

  it('after the refusal nothing more is sent: no retry, no further update, no new draft', async () => {
    const { server, autosave, draftIds, statuses } = staleForm();
    await wait();
    // No retry by itself, however long the form stays open.
    await wait(60 * 60_000);
    // Nor with the next changes, nor when the form is left.
    autosave.change({ title: 'More text from this form' });
    await wait();
    autosave.change({ title: 'And more' });
    await autosave.flush({ keepalive: true });
    await wait(60 * 60_000);

    expect(server.requests).toEqual(['update:7']);
    expect(server.transport.update).toHaveBeenCalledTimes(1);
    expect(server.transport.create).not.toHaveBeenCalled();
    expect(server.drafts.size).toBe(1);
    expect(server.drafts.get(7)).toEqual({ title: 'Saved in another tab' });
    // The form still names the same draft, and the person sees that it is not saved.
    expect(autosave.draftId()).toBe(7);
    expect(draftIds).toEqual([]);
    expect(statuses.at(-1)).toBe('error');
  });

  it('a draft the form made itself is protected the same way', async () => {
    const { server, autosave } = setup();
    autosave.touch({ title: '' });
    autosave.change({ title: 'Fund' });
    await wait();
    server.saveElsewhere(1, { title: 'Changed by an AI app' });
    autosave.change({ title: 'Fund the garden' });
    await wait();
    autosave.change({ title: 'Fund the garden now' });
    await wait(60 * 60_000);
    expect(server.requests).toEqual(['create', 'update:1']);
    expect(server.drafts.get(1)).toEqual({ title: 'Changed by an AI app' });
  });

  it('publishing from this form still removes the draft, so none is left behind', async () => {
    const { server, autosave } = staleForm();
    await wait();
    await autosave.consume();
    expect(server.requests).toEqual(['update:7', 'remove:7:keepalive']);
    expect(server.drafts.size).toBe(0);
  });
});

describe('proposal draft autosave: failures', () => {
  it('a save that fails is reported, and tried again by itself', async () => {
    const { server, autosave, statuses } = setup();
    server.failWith(500);
    autosave.touch({ title: '' });
    autosave.change({ title: 'Fund' });
    await wait();
    expect(server.requests).toEqual(['create']);
    expect(statuses).toEqual(['saving', 'error']);

    server.failWith(null);
    await wait(PROPOSAL_DRAFT_RETRY_MS);
    expect(server.requests).toEqual(['create', 'create']);
    expect(server.drafts.get(1)).toEqual({ title: 'Fund' });
    expect(statuses.at(-1)).toBe('saved');
  });

  it('gives up retrying by itself after a few tries, and tries again with the next change', async () => {
    const { server, autosave } = setup();
    server.failWith(500);
    autosave.touch({ title: '' });
    autosave.change({ title: 'Fund' });
    await wait(60 * 60_000);
    expect(server.requests).toHaveLength(1 + PROPOSAL_DRAFT_SAVE_RETRIES);

    server.failWith(null);
    autosave.change({ title: 'Fund the garden' });
    await wait();
    expect(server.drafts.size).toBe(1);
    expect(server.drafts.get(1)).toEqual({ title: 'Fund the garden' });
  });

  it.each([401, 403])(
    'one %i does not end the autosave: the next try saves',
    async (status) => {
      const { server, autosave, statuses } = setup();
      server.failWith(status);
      autosave.touch({ title: '' });
      autosave.change({ title: 'Fund' });
      await wait();
      expect(statuses).toEqual(['saving', 'error']);

      server.failWith(null);
      autosave.change({ title: 'Fund the garden' });
      await wait();
      expect(server.drafts.get(1)).toEqual({ title: 'Fund the garden' });
      expect(statuses.at(-1)).toBe('saved');
    },
  );

  it.each([401, 403])(
    'stops sending after several %i in a row',
    async (status) => {
      const { server, autosave, statuses } = setup();
      server.failWith(status);
      autosave.touch({ title: '' });
      autosave.change({ title: 'Fund' });
      await wait(60 * 60_000);
      expect(server.requests).toHaveLength(PROPOSAL_DRAFT_REFUSALS_MAX);
      expect(statuses.at(-1)).toBe('error');

      server.failWith(null);
      autosave.change({ title: 'Fund the garden' });
      await wait(60 * 60_000);
      await autosave.flush({ keepalive: true });
      expect(server.requests).toHaveLength(PROPOSAL_DRAFT_REFUSALS_MAX);
      expect(server.drafts.size).toBe(0);
    },
  );

  it('a failed create is tried again as a create, and makes one draft', async () => {
    const { server, autosave } = setup();
    server.failWith(500);
    autosave.touch({ title: '' });
    autosave.change({ title: 'Fund' });
    await wait();
    server.failWith(null);
    autosave.change({ title: 'Fund the garden' });
    await wait();
    expect(server.requests).toEqual(['create', 'create']);
    expect(server.drafts.size).toBe(1);
    // The retry that was waiting finds nothing left to save.
    await wait(60 * 60_000);
    expect(server.requests).toEqual(['create', 'create']);
  });

  it('a request that throws is an error, not a crash', async () => {
    const { server, autosave, statuses } = setup();
    server.throwOnce();
    autosave.touch({ title: '' });
    autosave.change({ title: 'Fund' });
    await wait();
    expect(statuses).toEqual(['saving', 'error']);
    autosave.change({ title: 'Fund 2' });
    await wait();
    expect(server.drafts.get(1)).toEqual({ title: 'Fund 2' });
  });
});

describe('proposal draft autosave: leaving the form', () => {
  it('flush saves what is waiting at once, on a request that outlives the page', async () => {
    const { server, autosave } = setup();
    autosave.touch({ title: '' });
    autosave.change({ title: 'Fund' });
    await autosave.flush({ keepalive: true });
    expect(server.requests).toEqual(['create:keepalive']);
    // The debounce it replaced does not fire a second save.
    await wait(60_000);
    expect(server.requests).toEqual(['create:keepalive']);
  });

  it('flush with nothing waiting sends nothing', async () => {
    const { server, autosave } = setup();
    autosave.touch({ title: '' });
    autosave.change({ title: 'Fund' });
    await wait();
    await autosave.flush({ keepalive: true });
    expect(server.requests).toEqual(['create']);
  });

  it('dispose drops a waiting save', async () => {
    const { server, autosave } = setup();
    autosave.touch({ title: '' });
    autosave.change({ title: 'Fund' });
    autosave.dispose();
    await wait(60_000);
    expect(server.requests).toEqual([]);
  });
});

describe('proposal draft autosave: the proposal is published', () => {
  it('removes the draft and saves nothing after', async () => {
    const { server, autosave, statuses, draftIds } = setup();
    autosave.touch({ title: '' });
    autosave.change({ title: 'Fund' });
    await wait();
    await autosave.consume();
    expect(server.requests).toEqual(['create', 'remove:1:keepalive']);
    expect(server.drafts.size).toBe(0);
    expect(autosave.draftId()).toBeNull();
    expect(draftIds).toEqual([1, null]);
    expect(statuses.at(-1)).toBe('idle');

    autosave.change({ title: 'Fund again' });
    await wait(60_000);
    await autosave.flush({ keepalive: true });
    expect(server.requests).toEqual(['create', 'remove:1:keepalive']);
  });

  it('a save still in flight lands first, then the draft is removed: nothing is left behind', async () => {
    const { server, autosave } = setup();
    autosave.touch({ title: '' });
    autosave.change({ title: 'Fund' });
    server.holdRequests();
    await wait();
    expect(server.requests).toEqual(['create']);

    const consumed = autosave.consume();
    server.release();
    await consumed;
    expect(server.requests).toEqual(['create', 'remove:1:keepalive']);
    expect(server.drafts.size).toBe(0);
  });

  it('a change still waiting for its pause is dropped, not saved as a new draft', async () => {
    const { server, autosave } = setup();
    autosave.touch({ title: '' });
    autosave.change({ title: 'Fund' });
    await autosave.consume();
    await wait(60_000);
    expect(server.requests).toEqual([]);
    expect(server.drafts.size).toBe(0);
  });

  it('a removal that fails is tried again until the draft is gone', async () => {
    const { server, autosave, draftIds } = setup({
      initialDraftId: 7,
      initialPayload: { title: 'Fund' },
    });
    server.failRemovals(PROPOSAL_DRAFT_REMOVE_ATTEMPTS - 1);
    const consumed = autosave.consume();
    await wait(60 * 60_000);
    await consumed;
    expect(server.requests).toEqual(
      Array.from(
        { length: PROPOSAL_DRAFT_REMOVE_ATTEMPTS },
        () => 'remove:7:keepalive',
      ),
    );
    expect(server.drafts.has(7)).toBe(false);
    expect(autosave.draftId()).toBeNull();
    expect(draftIds).toEqual([null]);
  });

  it('a removal that keeps failing stops after a few tries and still knows its draft', async () => {
    const { server, autosave, draftIds } = setup({
      initialDraftId: 7,
      initialPayload: { title: 'Fund' },
    });
    server.failRemovals(100);
    const consumed = autosave.consume();
    await wait(60 * 60_000);
    await consumed;
    expect(server.requests).toHaveLength(PROPOSAL_DRAFT_REMOVE_ATTEMPTS);
    expect(autosave.draftId()).toBe(7);
    expect(draftIds).toEqual([]);
  });

  it('removes a resumed draft the person published without changing it', async () => {
    const { server, autosave } = setup({
      initialDraftId: 7,
      initialPayload: { title: 'Fund' },
    });
    await autosave.consume();
    expect(server.requests).toEqual(['remove:7:keepalive']);
    expect(server.drafts.has(7)).toBe(false);
  });

  it('a form that never had a draft removes nothing', async () => {
    const { server, autosave } = setup();
    await autosave.consume();
    expect(server.requests).toEqual([]);
  });

  it('consuming twice removes once', async () => {
    const { server, autosave } = setup({
      initialDraftId: 7,
      initialPayload: { title: 'Fund' },
    });
    await Promise.all([autosave.consume(), autosave.consume()]);
    expect(server.requests).toEqual(['remove:7:keepalive']);
  });
});
