import { unstable_serialize } from 'swr';
import { documentBySlugEndpoint } from '@web/hooks/use-document-by-slug';
import type { ProposalSeedData } from './proposal-seed';

/**
 * The server's read of a proposal, keyed as the screen's own requests are:
 * `useDocumentBySlug` and `useProposalDetailsWeb3Rpc`.
 */
export function proposalSeedFallback(
  seed: ProposalSeedData | null,
): Record<string, unknown> {
  if (!seed) return {};
  const fallback: Record<string, unknown> = {
    [unstable_serialize([documentBySlugEndpoint(seed.documentSlug)])]:
      seed.document,
  };
  const proposalId = seed.document.web3ProposalId;
  if (seed.proposalCore !== undefined && proposalId != null) {
    fallback[unstable_serialize([Number(proposalId), 'proposalDetails'])] =
      seed.proposalCore;
  }
  return fallback;
}
