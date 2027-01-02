import { headers } from 'next/headers';
import { tryDecodeUriPart } from '@hypha-platform/ui-utils';
import { WL_SPACE_HEADER } from '@web/lib/white-label/constants';
import { loadProposalSeed } from '@web/lib/proposal-seed';
import { ProposalPage } from './proposal-page';
import { ProposalSeed } from './proposal-seed';

type PageProps = {
  params: Promise<{ documentSlug: string }>;
};

/**
 * The proposal is read here, while the page's scripts are still on their way,
 * and sent to the screen when it answers, as the first answer of the requests
 * the screen makes anyway. The page does not wait for it, and the screen is
 * unchanged: it shows the same data it would have fetched, and still fetches.
 */
export default async function ProposalRoute({ params }: PageProps) {
  const { documentSlug: documentSlugRaw } = await params;
  const headerList = await headers();
  // A mapped host answers the document request for its own Space only; leave
  // that check to the request.
  const seed = headerList.get(WL_SPACE_HEADER)
    ? undefined
    : loadProposalSeed(tryDecodeUriPart(documentSlugRaw));

  return (
    <ProposalSeed seed={seed}>
      <ProposalPage />
    </ProposalSeed>
  );
}
