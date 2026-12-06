import { notFound } from 'next/navigation';
import {
  SpaceContextSection,
  SpaceTabAccessWrapper,
} from '@hypha-platform/epics';

import {
  getWhiteLabelSpace,
  type WhiteLabelPageProps,
} from '../../../../_lib/space';

/**
 * The Space's Compass sections, read-only: cards, filters, the official text
 * and the shared draft. No discussion (Matrix is not mounted here), no section
 * agent, no editing; Submit for voting follows the delivery's create
 * capability (hidden, or a full-app link). Data from the Space's `context`
 * routes, which check access.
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
        <SpaceContextSection readOnly spaceSlug={slug} />
      </div>
    </SpaceTabAccessWrapper>
  );
}
