import { Locale } from '@hypha-platform/i18n';
import { getTranslations } from 'next-intl/server';

import { HomeAdventuresAll } from '../_components/home-see-all';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: Locale }>;
}) {
  const { lang } = await params;
  const t = await getTranslations({ locale: lang, namespace: 'HomeFeed' });
  return { title: t('metaAdventures') };
}

type PageProps = {
  params: Promise<{ lang: Locale }>;
};

export default async function Page(props: PageProps) {
  const { lang } = await props.params;
  return <HomeAdventuresAll lang={lang} />;
}
