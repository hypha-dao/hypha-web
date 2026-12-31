import { parseCoreContributorListStatus } from '@hypha-platform/core/client';
import {
  SpaceCoreContributorsSection,
  SpaceTabAccessWrapper,
} from '@hypha-platform/epics';
import { Locale } from '@hypha-platform/i18n';
import { getTranslations } from 'next-intl/server';
import { getSpaceShell } from '@web/lib/space-shell';
import { TabScreenTitle } from '../_components/tab-screen-title';

type PageProps = {
  params: Promise<{ lang: Locale; id: string }>;
  searchParams: Promise<{ status?: string | string[] }>;
};

export default async function CoreContributorsTabPage({
  params,
  searchParams,
}: PageProps) {
  const { lang, id } = await params;
  const { status } = await searchParams;
  const t = await getTranslations('CoreContributor');
  const spaceFromDb = await getSpaceShell(id);
  const statusValue = Array.isArray(status) ? status[0] : status;

  return (
    <SpaceTabAccessWrapper
      spaceId={spaceFromDb?.web3SpaceId as number}
      spaceSlug={id}
    >
      <div className="flex flex-col gap-4 py-4">
        <TabScreenTitle title={t('pageTitle')} lang={lang} />
        <SpaceCoreContributorsSection
          spaceSlug={id}
          lang={lang}
          status={parseCoreContributorListStatus(statusValue)}
        />
      </div>
    </SpaceTabAccessWrapper>
  );
}
