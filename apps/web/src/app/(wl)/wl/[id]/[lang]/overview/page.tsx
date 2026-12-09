import { SpaceTabAccessWrapper } from '@hypha-platform/epics';

import { SpaceOpsHome } from '@web/app/(main)/[lang]/dho/[id]/@tab/overview/_components/space-ops-home';
import type { WhiteLabelPageProps } from '../../../../_lib/space';

export default async function WhiteLabelOverviewPage(
  props: WhiteLabelPageProps,
) {
  const { id: slug } = await props.params;

  return (
    <SpaceTabAccessWrapper spaceSlug={slug}>
      <SpaceOpsHome spaceSlug={slug} />
    </SpaceTabAccessWrapper>
  );
}
