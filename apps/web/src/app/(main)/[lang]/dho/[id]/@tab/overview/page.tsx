import { Suspense } from 'react';
import { Locale } from '@hypha-platform/i18n';
import {
  SpaceInviteArrival,
  SpaceTabAccessWrapper,
} from '@hypha-platform/epics';
// Not from the index: this name sits in the `common` part of it, and a server
// file that reaches that part loads every browser module in it with the page.
import { ApplyAppLayoutFromQuery } from '@hypha-platform/epics/apply-app-layout-from-query';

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
      <SpaceTabAccessWrapper spaceSlug={id} holdWhilePending>
        <SpaceOpsHome spaceSlug={id} />
      </SpaceTabAccessWrapper>
    </>
  );
}
