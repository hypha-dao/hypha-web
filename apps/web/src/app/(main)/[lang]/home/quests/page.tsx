import { Locale } from '@hypha-platform/i18n';
import { redirect } from 'next/navigation';

type PageProps = {
  params: Promise<{ lang: Locale }>;
};

/** Old address of My quests, now My adventures. */
export default async function Page(props: PageProps) {
  const { lang } = await props.params;
  redirect(`/${lang}/home/adventures`);
}
