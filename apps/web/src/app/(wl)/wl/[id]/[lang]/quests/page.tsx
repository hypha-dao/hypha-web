import {
  SpaceQuestsSection,
  SpaceTabAccessWrapper,
} from '@hypha-platform/epics';

import type { WhiteLabelPageProps } from '../../../../_lib/space';

/**
 * The Space's quests, read-only. New quest and the viewer's drafts follow the
 * delivery's create capability (hidden, or a full-app link); quest cards open
 * the detail served under this section. Data from the Space's `quests` route,
 * which checks access.
 */
export default async function WhiteLabelQuestsPage(props: WhiteLabelPageProps) {
  const { id: slug } = await props.params;

  return (
    <SpaceTabAccessWrapper spaceSlug={slug}>
      <div className="w-full min-w-0 py-4">
        <SpaceQuestsSection spaceSlug={slug} />
      </div>
    </SpaceTabAccessWrapper>
  );
}
