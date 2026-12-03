import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { Locale } from '@hypha-platform/i18n';
import { RootEntryRedirect } from './_components/root-entry-redirect';

type PageProps = {
  params: Promise<{ lang: Locale }>;
};

const PRIVY_SESSION_COOKIES = [
  'privy-token',
  'privy-id-token',
  'privy-session',
  'privy-refresh-token',
] as const;

export default async function Index(props: PageProps) {
  const params = await props.params;
  const { lang } = params;
  const jar = await cookies();
  if (PRIVY_SESSION_COOKIES.some((name) => jar.has(name))) {
    redirect(`/${lang}/home`);
  }

  return <RootEntryRedirect lang={lang} />;
}
