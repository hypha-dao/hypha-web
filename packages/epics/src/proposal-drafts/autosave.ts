import { serializeDraftPayload } from './draft-payload';

export const PROPOSAL_DRAFT_AUTOSAVE_MS = 800;
/** A save that failed is tried again after this long, then twice as long, and so on. */
export const PROPOSAL_DRAFT_RETRY_MS = 5_000;
/** How often a failed save is tried again by itself. A new change always tries again. */
export const PROPOSAL_DRAFT_SAVE_RETRIES = 3;
/** After this many refusals in a row (not signed in, not allowed) nothing more is sent. */
export const PROPOSAL_DRAFT_REFUSALS_MAX = 3;
/** Removing a published draft is tried this many times. */
export const PROPOSAL_DRAFT_REMOVE_ATTEMPTS = 3;

export type ProposalDraftSaveState = 'idle' | 'saving' | 'saved' | 'error';

export type DraftSaveReply =
  /** `updatedAt` is the time of this save, as the server stored it. */
  | { ok: true; id: number; updatedAt: string | null }
  | { ok: false; status: number };

/** How the autosave reaches the server. `keepalive` asks for a request that outlives the page. */
export type ProposalDraftTransport = {
  create(
    payload: Record<string, unknown>,
    options: { keepalive: boolean },
  ): Promise<DraftSaveReply>;
  /**
   * `expectedUpdatedAt` is the `updatedAt` of the draft as this form last loaded or saved it.
   * The server replaces the draft only if that is still its last save, and answers 409 if not.
   */
  update(
    draftId: number,
    payload: Record<string, unknown>,
    options: { keepalive: boolean; expectedUpdatedAt: string | null },
  ): Promise<DraftSaveReply>;
  /** True when the draft is gone (removed now, or already absent). */
  remove(draftId: number, options: { keepalive: boolean }): Promise<boolean>;
};

export type ProposalDraftAutosaveOptions = {
  transport: ProposalDraftTransport;
  /** The draft the form was opened on, or null for a new form. */
  initialDraftId: number | null;
  /** The `updatedAt` of that draft as it was loaded, or null for a new form. */
  initialUpdatedAt?: string | null;
  /** The form's values when it opened. */
  initialPayload: Record<string, unknown>;
  debounceMs?: number;
  retryMs?: number;
  onStatus?: (status: ProposalDraftSaveState) => void;
  /** Called when the form gets a draft (its id) or loses it (null). */
  onDraftId?: (draftId: number | null) => void;
  /** Called after each save that was stored, with its `updatedAt`. */
  onSaved?: (updatedAt: string | null) => void;
};

export type ProposalDraftAutosave = {
  /**
   * The person started working on the form (a key, a click, a paste). `payload` is the form as
   * it was just before: what the form set by itself until then is not their work, so it is not
   * saved on its own. Only the first call counts.
   */
  touch(payload: Record<string, unknown>): void;
  /** The form's values changed. Saved, debounced, once the person has touched the form. */
  change(payload: Record<string, unknown>): void;
  /** Saves what is waiting now. Resolves when every save so far has finished. */
  flush(options?: { keepalive?: boolean }): Promise<void>;
  /** The proposal was published: the draft is removed and nothing is saved after. */
  consume(): Promise<void>;
  /** Drops a waiting save without sending it. */
  dispose(): void;
  draftId(): number | null;
};

/**
 * The autosave of one open create form.
 *
 * - Saves are debounced, and run one after another: a save never starts while another is in
 *   flight, so the first save creates the draft once and every later one updates that draft.
 * - Nothing is saved until the person touches the form and its values then differ from what
 *   they were: an untouched form gets no draft, and a draft that is only opened is not
 *   written again. Values the form fills in by itself while it loads are not a change.
 * - Content that is already saved is not sent again.
 * - A save that fails is tried again by itself a few times, and again with the next change. A
 *   single refusal does not end the autosave: only several in a row do.
 * - Every update names the save it builds on (`expectedUpdatedAt`). When the draft was saved
 *   somewhere else in between (another tab, an AI app), the server refuses (409) and this form
 *   sends nothing more: its values stay in the form, and are never written over the newer
 *   draft or saved as a second one.
 * - Once the proposal is published the draft is removed, after any save still in flight, so a
 *   save that lands late cannot leave a draft behind. A removal that fails is tried again.
 */
export function createProposalDraftAutosave({
  transport,
  initialDraftId,
  initialUpdatedAt = null,
  initialPayload,
  debounceMs = PROPOSAL_DRAFT_AUTOSAVE_MS,
  retryMs = PROPOSAL_DRAFT_RETRY_MS,
  onStatus,
  onDraftId,
  onSaved,
}: ProposalDraftAutosaveOptions): ProposalDraftAutosave {
  let draftId = initialDraftId;
  // The last save of the draft this form knows of: its own, or the one it was opened on.
  let savedAt = initialDraftId === null ? null : initialUpdatedAt;
  let saved = serializeDraftPayload(initialPayload);
  let latest: { payload: Record<string, unknown>; serialized: string } | null =
    null;
  let touched = false;
  let stopped = false;
  let failures = 0;
  let refusals = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let chain: Promise<void> = Promise.resolve();

  const clearTimer = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const pending = () => latest !== null && latest.serialized !== saved;

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => setTimeout(resolve, ms));

  function saveFailed(refused: boolean) {
    onStatus?.('error');
    failures += 1;
    refusals = refused ? refusals + 1 : 0;
    if (refusals >= PROPOSAL_DRAFT_REFUSALS_MAX) {
      // Not signed in, or not allowed to draft here: nothing more is sent.
      stopped = true;
      clearTimer();
      return;
    }
    if (failures > PROPOSAL_DRAFT_SAVE_RETRIES || timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      void enqueue(false);
    }, retryMs * 2 ** (failures - 1));
  }

  async function saveOnce(keepalive: boolean): Promise<void> {
    if (stopped || !latest) return;
    const snapshot = latest;
    if (snapshot.serialized === saved) return;
    if (!touched) return;
    onStatus?.('saving');
    let reply: DraftSaveReply;
    try {
      reply =
        draftId === null
          ? await transport.create(snapshot.payload, { keepalive })
          : await transport.update(draftId, snapshot.payload, {
              keepalive,
              expectedUpdatedAt: savedAt,
            });
      if (!reply.ok && reply.status === 404 && draftId !== null) {
        // The draft was deleted elsewhere while this form stayed open: start a new one.
        draftId = null;
        savedAt = null;
        onDraftId?.(null);
        reply = await transport.create(snapshot.payload, { keepalive });
      }
    } catch {
      saveFailed(false);
      return;
    }
    if (!reply.ok) {
      if (reply.status === 409) {
        // The draft was saved elsewhere since this form last saved it. Sending again would
        // only be refused again, and a new draft would be a copy: nothing more is sent.
        stopped = true;
        clearTimer();
        onStatus?.('error');
        return;
      }
      saveFailed(reply.status === 401 || reply.status === 403);
      return;
    }
    failures = 0;
    refusals = 0;
    savedAt = reply.updatedAt;
    onSaved?.(reply.updatedAt);
    if (draftId !== reply.id) {
      draftId = reply.id;
      onDraftId?.(reply.id);
    }
    saved = snapshot.serialized;
    onStatus?.(pending() ? 'saving' : 'saved');
  }

  function enqueue(keepalive: boolean) {
    chain = chain.then(() => saveOnce(keepalive)).catch(() => undefined);
    return chain;
  }

  async function removeDraft(): Promise<void> {
    for (let attempt = 1; draftId !== null; attempt += 1) {
      const gone = await transport
        .remove(draftId, { keepalive: true })
        .catch(() => false);
      if (gone) {
        draftId = null;
        onDraftId?.(null);
        return;
      }
      if (attempt >= PROPOSAL_DRAFT_REMOVE_ATTEMPTS) return;
      await sleep(retryMs * attempt);
    }
  }

  return {
    touch(payload) {
      if (touched || stopped) return;
      touched = true;
      saved = serializeDraftPayload(payload);
    },
    change(payload) {
      if (stopped) return;
      latest = { payload, serialized: serializeDraftPayload(payload) };
      clearTimer();
      if (!touched || !pending()) return;
      timer = setTimeout(() => {
        timer = null;
        void enqueue(false);
      }, debounceMs);
    },
    flush({ keepalive = false } = {}) {
      const waiting = timer !== null;
      clearTimer();
      if (waiting && !stopped && pending()) return enqueue(keepalive);
      return chain;
    },
    consume() {
      stopped = true;
      clearTimer();
      chain = chain
        .then(removeDraft)
        .catch(() => undefined)
        .then(() => onStatus?.('idle'));
      return chain;
    },
    dispose() {
      clearTimer();
    },
    draftId: () => draftId,
  };
}
