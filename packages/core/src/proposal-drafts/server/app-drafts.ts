import type { DbConfig } from '../../common/server/types';
import { storableFormPayload, type ProposalDraftIssue } from '../payload';
import type { ProposalDraftRecord, ProposalDraftTypeKey } from '../types';
import {
  countProposalDrafts,
  insertProposalDraft,
  replaceProposalDraftPayload,
} from './store';

/**
 * A person's own drafts in one space, as the app's create forms save them. Higher than the cap
 * of an AI app: it only stops a runaway page from filling the table.
 */
export const PROPOSAL_DRAFTS_PER_SPACE_APP_MAX = 100;

export type SaveFormDraftResult =
  | { ok: true; draft: ProposalDraftRecord; created: boolean }
  | {
      ok: false;
      error: 'invalid_input' | 'not_found' | 'limit_reached';
      issues?: ProposalDraftIssue[];
    }
  /** The draft was saved since `expectedUpdatedAt`. `draft` is what is stored now. */
  | { ok: false; error: 'conflict'; draft: ProposalDraftRecord };

/**
 * The autosave of a create form: stores the form's current values as this person's draft.
 * Without `draftId` a new draft is made; with it that draft is replaced, and only if it is this
 * person's, in this space and of this proposal type (anything else is `not_found`). With
 * `expectedUpdatedAt` it is replaced only if it was last saved at that moment; a draft saved
 * since then is left as it is (`conflict`).
 */
export async function saveFormProposalDraft(
  {
    spaceId,
    authorPersonId,
    proposalType,
    draftId,
    payload,
    expectedUpdatedAt,
  }: {
    spaceId: number;
    authorPersonId: number;
    proposalType: ProposalDraftTypeKey;
    draftId?: number;
    payload: unknown;
    /** ISO 8601. Only read with `draftId`. */
    expectedUpdatedAt?: string;
  },
  { db }: DbConfig,
): Promise<SaveFormDraftResult> {
  const storable = storableFormPayload(payload);
  if (!storable.ok) {
    return { ok: false, error: 'invalid_input', issues: storable.issues };
  }
  if (draftId !== undefined) {
    const replaced = await replaceProposalDraftPayload(
      {
        draftId,
        authorPersonId,
        spaceId,
        proposalType,
        title: storable.title,
        payload: storable.payload,
        expectedUpdatedAt,
      },
      { db },
    );
    return replaced.ok
      ? { ok: true, draft: replaced.draft, created: false }
      : replaced;
  }
  const held = await countProposalDrafts({ authorPersonId, spaceId }, { db });
  if (held >= PROPOSAL_DRAFTS_PER_SPACE_APP_MAX) {
    return { ok: false, error: 'limit_reached' };
  }
  const draft = await insertProposalDraft(
    {
      spaceId,
      authorPersonId,
      proposalType,
      title: storable.title,
      payload: storable.payload,
    },
    { db },
  );
  return { ok: true, draft, created: true };
}
