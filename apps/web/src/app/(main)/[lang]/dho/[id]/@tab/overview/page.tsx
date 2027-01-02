import { Suspense } from 'react';
import { Locale } from '@hypha-platform/i18n';
import {
  SpaceInviteArrival,
  SpaceTabAccessWrapper,
} from '@hypha-platform/epics';
// Not from the index: this name sits in the `common` part of it, and a server
// file that reaches that part loads every browser module in it with the page.
import { ApplyAppLayoutFromQuery } from '@hypha-platform/epics/apply-app-layout-from-query';

import { readSpaceAccessForPage } from '@web/lib/space-access-seed';
import { getSpaceShell } from '@web/lib/space-shell';

import { TabLoadingSkeleton } from '../_components/tab-loading-skeleton';
import { SpaceOpsHome } from './_components/space-ops-home';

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
  // The layout has read this row in the same request. With the on-chain id
  // known here, the access read starts with the first render in the browser
  // instead of after a second request for the space.
  const shell = await getSpaceShell(id);
  const web3SpaceId =
    typeof shell?.web3SpaceId === 'number' ? shell.web3SpaceId : undefined;
  // Read here while the scripts load, and sent when it answers without
  // holding the page: a public space then opens without waiting for the
  // browser's own read of the same value.
  const initialAccess =
    web3SpaceId === undefined ? undefined : readSpaceAccessForPage(web3SpaceId);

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
      <SpaceTabAccessWrapper
        spaceId={web3SpaceId}
        spaceSlug={id}
        holdWhilePending
        initialAccess={initialAccess}
        pendingFallback={
          <TabLoadingSkeleton layout="overview" showTitle={false} />
        }
      >
        <SpaceOpsHome
          spaceSlug={id}
          initialScreenLayout={shell?.screenLayout}
        />
      </SpaceTabAccessWrapper>
    </>
  );
}
