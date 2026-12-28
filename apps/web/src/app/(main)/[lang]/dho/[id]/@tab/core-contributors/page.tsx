import { Locale } from '@hypha-platform/i18n';
import { redirect } from 'next/navigation';
import { getDhoPathOverview } from '../overview/constants';

type PageProps = {
  params: Promise<{ lang: Locale; id: string }>;
};

export default async function CoreContributorsTabPage({ params }: PageProps) {
  const { lang, id } = await params;
  redirect(getDhoPathOverview(lang, id));
}
