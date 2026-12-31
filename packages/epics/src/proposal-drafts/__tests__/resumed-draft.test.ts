import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getResubmitPayloadForTemplate } from '../../utils/resubmit-proposal-template';
import { RESUBMIT_PROPOSAL_DATA_KEY } from '../../utils/resubmit-proposal-template';
import {
  resumedProposalDraftPayload,
  setResumedProposalDraft,
} from '../resumed-draft';

afterEach(() => {
  setResumedProposalDraft(null);
  vi.unstubAllGlobals();
});

describe('resumedProposalDraftPayload', () => {
  it('is null when no draft is open', () => {
    expect(resumedProposalDraftPayload('airdrop')).toBeNull();
    expect(resumedProposalDraftPayload('')).toBeNull();
  });

  it('gives the draft to the form of its own type only', () => {
    setResumedProposalDraft({
      proposalType: 'change-voting-method',
      payload: { title: 'New quorum', quorum: 40 },
    });
    expect(resumedProposalDraftPayload('change-voting-method')).toEqual({
      title: 'New quorum',
      quorum: 40,
    });
    expect(resumedProposalDraftPayload('change-entry-method')).toBeNull();
    expect(resumedProposalDraftPayload('')).toBeNull();
  });

  it('the root create form is the collective agreement', () => {
    setResumedProposalDraft({
      proposalType: 'collective-agreement',
      payload: { title: 'Rules' },
    });
    expect(resumedProposalDraftPayload('')).toEqual({ title: 'Rules' });
    expect(resumedProposalDraftPayload('airdrop')).toBeNull();
  });
});

describe('getResubmitPayloadForTemplate with a resumed draft', () => {
  const stored = new Map<string, string>();
  beforeEach(() => {
    stored.clear();
    vi.stubGlobal('window', {});
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
    });
  });

  it('answers with the resumed draft, so the form does not overwrite it with live values', () => {
    setResumedProposalDraft({
      proposalType: 'change-voting-method',
      payload: { title: 'New quorum', quorum: 40 },
    });
    expect(getResubmitPayloadForTemplate('change-voting-method')).toEqual({
      title: 'New quorum',
      quorum: 40,
    });
  });

  it('answers nothing for another form, and nothing once the draft is closed', () => {
    setResumedProposalDraft({
      proposalType: 'change-voting-method',
      payload: { title: 'New quorum' },
    });
    expect(getResubmitPayloadForTemplate('change-entry-method')).toBeNull();
    setResumedProposalDraft(null);
    expect(getResubmitPayloadForTemplate('change-voting-method')).toBeNull();
  });

  it('resubmit data for this form still comes first', () => {
    stored.set(
      RESUBMIT_PROPOSAL_DATA_KEY,
      JSON.stringify({
        resubmitTemplateSegment: 'change-voting-method',
        title: 'Resubmitted',
      }),
    );
    setResumedProposalDraft({
      proposalType: 'change-voting-method',
      payload: { title: 'Draft' },
    });
    expect(getResubmitPayloadForTemplate('change-voting-method')).toMatchObject(
      { title: 'Resubmitted' },
    );
  });

  it('resubmit data that cannot be read does not hide the draft', () => {
    stored.set(RESUBMIT_PROPOSAL_DATA_KEY, '{not json');
    setResumedProposalDraft({
      proposalType: 'airdrop',
      payload: { title: 'Draft' },
    });
    expect(getResubmitPayloadForTemplate('airdrop')).toEqual({
      title: 'Draft',
    });
  });
});
