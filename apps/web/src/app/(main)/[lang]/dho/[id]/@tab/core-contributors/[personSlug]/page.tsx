import {
  SpaceCoreContributorDetail,
  SpaceTabAccessWrapper,
} from '@hypha-platform/epics';
import { Locale } from '@hypha-platform/i18n';

type PageProps = {
  params: Promise<{ lang: Locale; id: string; personSlug: string }>;
};

export default async function CoreContributorDetailPage({ params }: PageProps) {
  const { id, personSlug } = await params;

  return (
    <SpaceTabAccessWrapper spaceSlug={id}>
      <div className="w-full min-w-0 py-4">
        <SpaceCoreContributorDetail
          spaceSlug={id}
          personSlug={decodeURIComponent(personSlug)}
        />
      </div>
    </SpaceTabAccessWrapper>
  );
}
