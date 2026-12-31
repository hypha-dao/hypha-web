import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const countDrafts = vi.fn();
const insertDraft = vi.fn();
const replaceDraft = vi.fn();
vi.mock('../server/store', () => ({
  countProposalDrafts: (...a: unknown[]) => countDrafts(...a),
  insertProposalDraft: (...a: unknown[]) => insertDraft(...a),
  replaceProposalDraftPayload: (...a: unknown[]) => replaceDraft(...a),
}));

import {
  PROPOSAL_DRAFTS_PER_SPACE_APP_MAX,
  saveFormProposalDraft,
} from '../server/app-drafts';

const db = {} as never;
const base = {
  spaceId: 3,
  authorPersonId: 7,
  proposalType: 'deploy-funds' as const,
};
const stored = { id: 11, title: 'Fund the garden' };

beforeEach(() => {
  vi.clearAllMocks();
  countDrafts.mockResolvedValue(0);
  insertDraft.mockResolvedValue(stored);
  replaceDraft.mockResolvedValue(stored);
});

describe('saveFormProposalDraft (the create form’s autosave)', () => {
  it('creates a draft for the signed-in person, without the fields the server sets', async () => {
    const saved = await saveFormProposalDraft(
      {
        ...base,
        payload: {
          title: 'Fund the garden',
          payouts: [{ amount: '' }],
          spaceId: 999,
          creatorId: 999,
          label: 'Funding',
        },
      },
      { db },
    );
    expect(saved).toEqual({ ok: true, draft: stored, created: true });
    expect(insertDraft).toHaveBeenCalledWith(
      {
        spaceId: 3,
        authorPersonId: 7,
        proposalType: 'deploy-funds',
        title: 'Fund the garden',
        payload: { title: 'Fund the garden', payouts: [{ amount: '' }] },
      },
      { db },
    );
    expect(replaceDraft).not.toHaveBeenCalled();
  });

  it('updates the draft it is given, scoped to the person, the space and the type', async () => {
    const saved = await saveFormProposalDraft(
      { ...base, draftId: 11, payload: { title: 'Fund the orchard' } },
      { db },
    );
    expect(saved).toEqual({ ok: true, draft: stored, created: false });
    expect(replaceDraft).toHaveBeenCalledWith(
      {
        draftId: 11,
        authorPersonId: 7,
        spaceId: 3,
        proposalType: 'deploy-funds',
        title: 'Fund the orchard',
        payload: { title: 'Fund the orchard' },
      },
      { db },
    );
    // An update never makes a second draft.
    expect(insertDraft).not.toHaveBeenCalled();
    expect(countDrafts).not.toHaveBeenCalled();
  });

  it("someone else's draft, or one of another space or type, is not found and nothing is created", async () => {
    replaceDraft.mockResolvedValue(null);
    expect(
      await saveFormProposalDraft(
        { ...base, draftId: 11, payload: { title: 'Mine now' } },
        { db },
      ),
    ).toEqual({ ok: false, error: 'not_found' });
    expect(insertDraft).not.toHaveBeenCalled();
  });

  it('refuses a payload that is not an object, and stores nothing', async () => {
    for (const payload of [null, 'text', 5, [1, 2]]) {
      const saved = await saveFormProposalDraft({ ...base, payload }, { db });
      expect(saved.ok).toBe(false);
      if (!saved.ok) expect(saved.error).toBe('invalid_input');
    }
    expect(insertDraft).not.toHaveBeenCalled();
    expect(replaceDraft).not.toHaveBeenCalled();
  });

  it('refuses a new draft when the person already holds the most allowed in the space', async () => {
    countDrafts.mockResolvedValue(PROPOSAL_DRAFTS_PER_SPACE_APP_MAX);
    expect(
      await saveFormProposalDraft(
        { ...base, payload: { title: 'One more' } },
        { db },
      ),
    ).toEqual({ ok: false, error: 'limit_reached' });
    expect(countDrafts).toHaveBeenCalledWith(
      { authorPersonId: 7, spaceId: 3 },
      { db },
    );
    expect(insertDraft).not.toHaveBeenCalled();
  });
});
