import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { Locale } from '@hypha-platform/i18n';
import {
  checkSpaceSlugExists,
  connectionFor,
  findEnergyCommunityBySpaceId,
} from '@hypha-platform/core/server';
import {
  ApplyAppLayoutFromQuery,
  SPACE_DASHBOARD_BOARD_VALUE,
  SpaceInviteArrival,
  SpaceTabAccessWrapper,
} from '@hypha-platform/epics';

import { SpaceOpsHome } from './_components/space-ops-home';
import { SpaceOverviewEntry } from './_components/space-overview-entry';

type PageProps = {
  params: Promise<{ lang: Locale; id: string }>;
  searchParams: Promise<{
    board?: string;
    invite?: string;
    layout?: string;
    lang?: string;
    theme?: string;
  }>;
};

export default async function OrganisationPage(props: PageProps) {
  const params = await props.params;
  const searchParams = await props.searchParams;

  const { id } = params;
  const stay =
    searchParams.board === SPACE_DASHBOARD_BOARD_VALUE ||
    Boolean(searchParams.invite);

  // Energy communities open on the dashboard. Deciding that here avoids painting
  // a blank overview and then navigating again in the browser. A database miss
  // falls through; the client entry still redirects if the community appears later.
  if (!stay) {
    let energyCommunity = false;
    try {
      const db = connectionFor({
        actor: { kind: 'service', name: 'space-overview' },
      });
      const found = await checkSpaceSlugExists({ slug: id }, { db });
      if (found.spaceId != null) {
        const community = await findEnergyCommunityBySpaceId(found.spaceId, {
          db,
        });
        energyCommunity = community != null;
      }
    } catch {
      energyCommunity = false;
    }
    if (energyCommunity) {
      redirect(`/${params.lang}/dho/${id}/energy`);
    }
  }

  return (
    <>
      <Suspense fallback={null}>
        <ApplyAppLayoutFromQuery />
      </Suspense>
      {searchParams.invite ? (
        <div className="pt-4">
          <SpaceInviteArrival
            lang={params.lang}
            spaceSlug={id}
            token={searchParams.invite}
            layout={searchParams.layout}
            theme={searchParams.theme}
            inviteLang={searchParams.lang}
          />
        </div>
      ) : null}
      <SpaceTabAccessWrapper spaceSlug={id}>
        <SpaceOverviewEntry spaceSlug={id} stay={stay}>
          <SpaceOpsHome spaceSlug={id} />
        </SpaceOverviewEntry>
      </SpaceTabAccessWrapper>
    </>
  );
}
