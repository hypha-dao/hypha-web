import { Locale } from '@hypha-platform/i18n';
import { RootEntryRedirect } from './_components/root-entry-redirect';

type PageProps = {
  params: Promise<{ lang: Locale }>;
};

/**
 * App root (`app.hypha.earth` / `/{lang}`).
 *
 * Always use {@link RootEntryRedirect}: last space → membership → Network.
 * Do not short-circuit signed-in users to `/home` — that skips visit history
 * and memberships. First paint stays fast via the boot frame + the client
 * fast-path when a preferred space slug is already in storage.
 */
export default async function Index(props: PageProps) {
  const params = await props.params;
  const { lang } = params;

  return <RootEntryRedirect lang={lang} />;
}
