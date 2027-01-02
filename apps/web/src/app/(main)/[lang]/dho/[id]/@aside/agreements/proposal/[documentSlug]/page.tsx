import { headers } from 'next/headers';
import { tryDecodeUriPart } from '@hypha-platform/ui-utils';
import { WL_SPACE_HEADER } from '@web/lib/white-label/constants';
import {
  PROPOSAL_DOCUMENT_WAIT_MS,
  loadProposalSeedParts,
  type ProposalSeedData,
} from '@web/lib/proposal-seed';
import { within } from '@web/lib/within';
import { ProposalPage } from './proposal-page';
import { ProposalSeed } from './proposal-seed';

type PageProps = {
  params: Promise<{ documentSlug: string }>;
};

/**
 * The proposal is read here, while the page's scripts are still on their way,
 * as the first answer of the requests the screen makes anyway. The screen is
 * unchanged: it shows the same data it would have fetched, and still fetches.
 *
 * The document is waited for, briefly (`PROPOSAL_DOCUMENT_WAIT_MS`): it is one
 * database read, and with it in the page the screen's first render in the
 * browser has the title and the text. The route's `loading.tsx` shows until
 * then, and the rest of the space is not held. The proposal's on-chain state
 * is not waited for: it is sent when it answers, as is the document when it
 * was slow.
 */
export default async function ProposalRoute({ params }: PageProps) {
  const { documentSlug: documentSlugRaw } = await params;
  const headerList = await headers();
  // A mapped host answers the document request for its own Space only; leave
  // that check to the request.
  if (headerList.get(WL_SPACE_HEADER)) {
    return (
      <ProposalSeed seed={undefined}>
        <ProposalPage />
      </ProposalSeed>
    );
  }

  const documentSlug = tryDecodeUriPart(documentSlugRaw);
  const parts = loadProposalSeedParts(documentSlug);
  const document = await within(parts.document, PROPOSAL_DOCUMENT_WAIT_MS);
  const initial: ProposalSeedData | null = document
    ? { documentSlug, document }
    : null;

  return (
    <ProposalSeed initial={initial} seed={parts.seed}>
      <ProposalPage />
    </ProposalSeed>
  );
}
