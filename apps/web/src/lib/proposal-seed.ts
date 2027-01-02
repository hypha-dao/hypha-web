import 'server-only';

import { getProposalDetails, type Document } from '@hypha-platform/core/client';
import {
  connectionFor,
  findDocumentBySlug,
  web3Client,
} from '@hypha-platform/core/server';
import { within } from './within';

/** How long the page waits for the chain before it leaves the read to the browser. */
const PROPOSAL_CORE_WAIT_MS = 1500;

export type ProposalSeedData = {
  documentSlug: string;
  /** As `GET /api/v1/documents/{slug}/` answers it (dates as text). */
  document: Document;
  /** `getProposalCore` as the browser reads it; absent when it was not read in time. */
  proposalCore?: unknown;
};

type Dependencies = {
  findDocument: (slug: string) => Promise<unknown>;
  readProposalCore: (proposalId: bigint) => Promise<unknown>;
  waitMs: number;
};

const defaultDependencies: Dependencies = {
  findDocument: (slug) =>
    findDocumentBySlug(
      { slug },
      {
        db: connectionFor({
          actor: { kind: 'service', name: 'proposal-seed' },
        }),
      },
    ),
  readProposalCore: (proposalId) =>
    web3Client.readContract(getProposalDetails({ proposalId })),
  waitMs: PROPOSAL_CORE_WAIT_MS,
};

/**
 * How long the page itself waits for the document. Within it the screen's
 * first render in the browser already has the title and the text; past it the
 * page is sent without them and they follow as before.
 */
export const PROPOSAL_DOCUMENT_WAIT_MS = 1000;

/** The document as the request gives it to the screen, or `null`. Never fails. */
async function readSeedDocument(
  documentSlug: string,
  dependencies: Dependencies,
): Promise<Document | null> {
  try {
    const found = await dependencies.findDocument(documentSlug);
    // The same value the request gives the screen: the row after JSON.
    return found ? (JSON.parse(JSON.stringify(found)) as Document) : null;
  } catch (error) {
    console.error('Failed to read the proposal for the page:', error);
    return null;
  }
}

async function seedWithProposalCore(
  documentSlug: string,
  document: Document | null,
  dependencies: Dependencies,
): Promise<ProposalSeedData | null> {
  if (!document) return null;

  const seed: ProposalSeedData = { documentSlug, document };
  const proposalId = document.web3ProposalId;
  if (proposalId == null || !Number.isFinite(Number(proposalId))) return seed;

  const core = await within(
    dependencies.readProposalCore(BigInt(Number(proposalId))),
    dependencies.waitMs,
  );
  if (core != null) seed.proposalCore = core;
  return seed;
}

/**
 * The same read in two steps, from one database query and one chain read:
 * `document` answers as soon as the database has, `seed` once the chain has
 * answered too (or was given up on). The page can wait for the first, which
 * is quick, and hand the second over for when it arrives.
 */
export function loadProposalSeedParts(
  documentSlug: string,
  dependencies: Dependencies = defaultDependencies,
): {
  document: Promise<Document | null>;
  seed: Promise<ProposalSeedData | null>;
} {
  const document = readSeedDocument(documentSlug, dependencies);
  const seed = document.then((found) =>
    seedWithProposalCore(documentSlug, found, dependencies),
  );
  return { document, seed };
}

/**
 * What the proposal screen asks for first, read on the server: the document,
 * and the proposal's on-chain state when it has one. Anything that fails or
 * is slow is left out; the browser then asks for it as it always did.
 */
export async function loadProposalSeed(
  documentSlug: string,
  dependencies: Dependencies = defaultDependencies,
): Promise<ProposalSeedData | null> {
  return loadProposalSeedParts(documentSlug, dependencies).seed;
}
