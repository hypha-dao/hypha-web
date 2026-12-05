import { Suspense } from 'react';
import { Locale } from '@hypha-platform/i18n';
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

  return (
    <>
      <Suspense fallback={null}>
        <ApplyAppLayoutFromQuery />
      </Suspense>
      <SpaceTabAccessWrapper spaceSlug={id}>
        <SpaceOverviewEntry spaceSlug={id} stay={stay}>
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
          <SpaceOpsHome spaceSlug={id} />
        </SpaceOverviewEntry>
      </SpaceTabAccessWrapper>
    </>
  );
}
