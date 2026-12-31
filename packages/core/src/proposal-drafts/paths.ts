import { getProposalDraftType } from './registry';
import type { ProposalDraftTypeKey } from './types';

/** Query parameter that opens a create form on a saved draft. */
export const PROPOSAL_DRAFT_QUERY_PARAM = 'draft';

/**
 * Path of a proposal type's create form from the space root: `agreements/create[/<segment>]`.
 * Every create form answers on this path, the Space settings ones included.
 */
export function proposalCreatePath(type: ProposalDraftTypeKey): string {
  const { segment } = getProposalDraftType(type);
  return segment ? `agreements/create/${segment}` : 'agreements/create';
}

/** Path from the space root that opens the create form on a draft. */
export function proposalDraftResumePath(
  type: ProposalDraftTypeKey,
  draftId: number,
): string {
  return `${proposalCreatePath(type)}?${PROPOSAL_DRAFT_QUERY_PARAM}=${draftId}`;
}

/** Locale-prefixed path that opens the create form on a draft. */
export function proposalDraftResumeHref(
  lang: string,
  spaceSlug: string,
  type: ProposalDraftTypeKey,
  draftId: number,
): string {
  return `/${lang}/dho/${spaceSlug}/${proposalDraftResumePath(type, draftId)}`;
}

/** Locale-prefixed path that opens the create-quest form on a quest draft. */
export function questDraftResumeHref(
  lang: string,
  spaceSlug: string,
  draftId: number,
): string {
  return `/${lang}/dho/${spaceSlug}/quests/new?draft=${draftId}`;
}
