import { notFound } from 'next/navigation';
import { SpaceTabAccessWrapper } from '@hypha-platform/epics';

import {
  getWhiteLabelSpace,
  type WhiteLabelPageProps,
} from '../../../../_lib/space';
import { WhiteLabelCompassSection } from './compass-section-client';

/**
 * The Space's Compass sections: cards, filters, the official text and the
 * shared draft. No discussion (Matrix is not mounted here) and no section
 * agent. Editing, add section and Submit for voting follow the client's
 * `compass` capability (a host with login): without it the page reads only,
 * and Submit for voting is hidden or a full-app link. Data from the Space's
 * `context` routes, which check access.
 */
export default async function WhiteLabelCompassPage(
  props: WhiteLabelPageProps,
) {
  const { id: slug } = await props.params;
  // The access wrapper needs the on-chain id; without one it would wait forever.
  const { web3SpaceId } = await getWhiteLabelSpace(slug);
  if (web3SpaceId == null) notFound();

  return (
    <SpaceTabAccessWrapper spaceId={web3SpaceId} spaceSlug={slug}>
      <div className="w-full min-w-0 py-4">
        <WhiteLabelCompassSection spaceSlug={slug} />
      </div>
    </SpaceTabAccessWrapper>
  );
}
