import { Locale } from '@hypha-platform/i18n';
import { RootEntryRedirect } from './_components/root-entry-redirect';

type PageProps = {
  params: Promise<{ lang: Locale }>;
};

export default async function Index(props: PageProps) {
  const params = await props.params;
  const { lang } = params;

  return <RootEntryRedirect lang={lang} />;
}
