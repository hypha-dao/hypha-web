import { Locale } from '@hypha-platform/i18n';
import { getTranslations } from 'next-intl/server';

import { HomeOpenQuestsPage } from '../../home/_components/home-open-quests';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: Locale }>;
}) {
  const { lang } = await params;
  const t = await getTranslations({ locale: lang, namespace: 'HomeFeed' });
  return { title: t('metaOpenQuests') };
}

type PageProps = {
  params: Promise<{ lang: Locale }>;
};

export default async function NetworkQuestsPage(props: PageProps) {
  const { lang } = await props.params;
  return <HomeOpenQuestsPage lang={lang} />;
}
