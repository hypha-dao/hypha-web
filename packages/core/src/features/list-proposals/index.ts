import 'server-only';

import type { ReadCtx, SharedReadCtx } from '../../data-access/types';
import { errorCodes } from '../../common/error-codes';
import { findAuthorProfiles } from '../../data-access/people';
import { loggableError } from '../../data-access/shared-context';
import { findProposalDocumentsPage } from '../../data-access/proposals';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import {
  readChainClock,
  readProposalCoreBatch,
  readProposalOutcomeIds,
  readSpaceGovernanceBatch,
} from '../../access/chain-reads';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess } from '../../access/policy';
import {
  buildProposalTally,
  deriveProposalListStatus,
  type ProposalListStatus,
  type ProposalTally,
} from '../../access/proposal-status';
import { toPublicAuthor, type PublicAuthor } from '../../api-v2/public-profile';

export type ListProposalsInput = {
  spaceSlug: string;
  /** Default `both`. Discussions and memory entries are never included. */
  state?: 'proposal' | 'agreement' | 'both';
  searchTerm?: string;
  /** Direction of `createdAt`, ties by id. Default `desc`. */
  direction?: 'asc' | 'desc';
  paging: { offset: number; limit: number };
  /** `tally` costs one chain read per page. */
  with?: { tally?: boolean };
};

export type ProposalListItem = {
  slug: string;
  title: string;
  /** Markdown as the author wrote it, or `null`. Cut and sanitised by the presentation. */
  description: string | null;
  /** The stored state of the document. */
  kind: 'proposal' | 'agreement';
  /**
   * User-defined text on the document (for example `Quest`). `null` when none. A Quest-labelled
   * document is a commitment going through the space's agreement process (K92).
   */
  label: string | null;
  /**
   * The proposal's id on chain (public), so anyone can check the on-chain record behind it.
   * `null` when the document has none.
   */
  web3ProposalId: number | null;
  /** `null` only when the document has no on-chain proposal id. */
  status: ProposalListStatus | null;
  /**
   * The author, never with an address: a person from the central record, or a Space. `null` when
   * there is no one to show: no central profile, or the profiles could not be read now.
   */
  creator: PublicAuthor | null;
  createdAt: Date;
  /** Only with `with.tally`; `null` = this proposal's chain read failed. */
  tally?: ProposalTally | null;
};

export type ListProposalsData = {
  items: ProposalListItem[];
  /** All the proposals and agreements the caller may see in this space, before paging. */
  total: number;
  asOf: string;
  asOfBlock: number | null;
};

/**
 * Feature function "list proposals": the proposals and agreements of one space. The access
 * policy runs first on the light host lookup. A status that cannot be read for the page fails
 * the call (`chain_read_failed`) so that "status is absent only without an on-chain id" holds.
 * Whether a document is visible depends on the space's access level only: no rule per document
 * exists in the data model.
 */
export async function listProposals(
  input: ListProposalsInput,
  ctx: ReadCtx | SharedReadCtx,
): Promise<{ ok: true; data: ListProposalsData } | Failure> {
  try {
    const host = await findSpaceHostFieldsBySlug(ctx, {
      slug: input.spaceSlug,
    });
    if (!host) return failure('not_found', 'Space not found');

    const decision = await decideSpaceAccess(host, ctx, {
      publicData: 'open',
      sharedData: true,
    });
    if (decision.outcome === 'none') {
      return decision.failure.code === 'access_check_failed'
        ? decision.failure
        : failure('not_found', 'Space not found');
    }

    const state = input.state ?? 'both';
    const page = await findProposalDocumentsPage(ctx, {
      spaceId: host.id,
      states: state === 'both' ? ['proposal', 'agreement'] : [state],
      searchTerm: input.searchTerm,
      direction: input.direction ?? 'desc',
      offset: input.paging.offset,
      limit: input.paging.limit,
    });

    // Names are optional: when they cannot be read, the list answers without its people. Started
    // here so that it runs next to the chain reads.
    const reading = findAuthorProfiles(
      ctx,
      page.data.map((doc) => doc.author),
    ).catch((error: unknown) => {
      // Codes only: a driver's message can hold the subjects.
      console.error(
        '[features] author profiles read failed',
        errorCodes(error),
      );
      return null;
    });

    const web3SpaceId =
      typeof host.web3SpaceId === 'number' ? host.web3SpaceId : null;
    let outcomes: Awaited<ReturnType<typeof readProposalOutcomeIds>> | null =
      null;
    if (web3SpaceId !== null && page.data.length > 0) {
      try {
        outcomes = await readProposalOutcomeIds(web3SpaceId);
      } catch (error) {
        console.error(
          '[features] proposal outcome read failed',
          loggableError(ctx, error),
        );
        return failure(
          'chain_read_failed',
          'Proposal status could not be read from the chain.',
        );
      }
    }

    const proposalIds = page.data
      .map((doc) => doc.web3ProposalId)
      .filter((id): id is number => id != null)
      .map(Number);
    const wantsTally = input.with?.tally === true;
    // Tally reads are optional: a rejected read gives `null` for the affected proposals.
    const optional = <T>(read: Promise<T>): Promise<T | null> =>
      read.catch((error) => {
        console.error(
          '[features] optional chain read failed',
          loggableError(ctx, error),
        );
        return null;
      });
    const [cores, governance, clock, profiles] = await Promise.all([
      wantsTally && proposalIds.length > 0
        ? optional(readProposalCoreBatch(proposalIds))
        : Promise.resolve(null),
      wantsTally && web3SpaceId !== null && proposalIds.length > 0
        ? optional(readSpaceGovernanceBatch([web3SpaceId]))
        : Promise.resolve(null),
      readChainClock(),
      reading,
    ]);
    const space =
      web3SpaceId !== null ? governance?.get(web3SpaceId) : undefined;

    const items = page.data.map((doc): ProposalListItem => {
      const item: ProposalListItem = {
        slug: doc.slug ?? '',
        title: doc.title,
        description: doc.description ? doc.description : null,
        kind: doc.state === 'agreement' ? 'agreement' : 'proposal',
        label: doc.label ? doc.label : null,
        web3ProposalId:
          doc.web3ProposalId != null ? Number(doc.web3ProposalId) : null,
        status: outcomes
          ? deriveProposalListStatus(doc.web3ProposalId, outcomes) ?? null
          : null,
        creator: toPublicAuthor(
          doc.creator,
          doc.author?.sub ? profiles?.get(doc.author.sub) : null,
        ),
        createdAt: doc.createdAt,
      };
      if (wantsTally && doc.web3ProposalId != null) {
        const core = cores?.get(Number(doc.web3ProposalId));
        item.tally = core
          ? buildProposalTally(
              core,
              space
                ? { quorum: BigInt(space.quorum), unity: BigInt(space.unity) }
                : null,
              clock.nowSeconds,
            )
          : null;
      }
      return item;
    });

    return {
      ok: true,
      data: {
        items,
        total: page.total,
        asOf: clock.asOf,
        asOfBlock: clock.asOfBlock,
      },
    };
  } catch (error) {
    console.error(
      '[features] list proposals failed',
      loggableError(ctx, error),
    );
    return failure(
      'access_check_failed',
      'Proposals could not be listed right now.',
    );
  }
}
