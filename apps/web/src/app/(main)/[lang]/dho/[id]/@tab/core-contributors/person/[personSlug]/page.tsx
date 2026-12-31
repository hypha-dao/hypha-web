import { parseCoreContributorDetailOrigin } from '@hypha-platform/core/client';
import {
  SpaceCoreContributorDetail,
  SpaceTabAccessWrapper,
} from '@hypha-platform/epics';
import { Locale } from '@hypha-platform/i18n';

type PageProps = {
  params: Promise<{ lang: Locale; id: string; personSlug: string }>;
  searchParams?: Promise<{
    from?: string | string[];
    status?: string | string[];
  }>;
};

export default async function CoreContributorDetailPage({
  params,
  searchParams,
}: PageProps) {
  const { id, personSlug } = await params;
  // The list's cards say they were the way in (`?from=list`). Anything else
  // is treated as the overview.
  const origin = parseCoreContributorDetailOrigin((await searchParams) ?? {});

  return (
    <SpaceTabAccessWrapper spaceSlug={id}>
      <div className="w-full min-w-0 py-4">
        <SpaceCoreContributorDetail
          spaceSlug={id}
          personSlug={decodeURIComponent(personSlug)}
          origin={origin}
        />
      </div>
    </SpaceTabAccessWrapper>
  );
}
