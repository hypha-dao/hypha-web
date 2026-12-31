import type { ProposalDraftRecord } from '@hypha-platform/core/client';

/**
 * The draft the open create form was resumed from, for code that is not a component: the
 * "skip the live sync, the form holds restored values" checks that resubmit already has.
 * Set by the draft gate before the form renders and cleared when the gate goes away.
 */
let resumed: Pick<ProposalDraftRecord, 'proposalType' | 'payload'> | null =
  null;

export function setResumedProposalDraft(
  draft: Pick<ProposalDraftRecord, 'proposalType' | 'payload'> | null,
) {
  resumed = draft;
}

/**
 * The resumed draft's values when the open form is of this type, else null. `segment` is the
 * create route's last segment; the root create form has none.
 */
export function resumedProposalDraftPayload(
  segment: string,
): Record<string, unknown> | null {
  if (!resumed) return null;
  const type = segment === '' ? 'collective-agreement' : segment;
  return resumed.proposalType === type ? resumed.payload : null;
}
