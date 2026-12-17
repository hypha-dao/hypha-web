import { requireAuthServerHost } from '../_lib/host-gate';
import { AuthIntlProvider, langParam, loadAuthIntl } from '../_lib/intl';
import { LoginClient } from './login-client';
import { CONNECTED_APPS_PAGE } from '../apps/paths';
import { isApprovalPagePath } from '../approve/_lib/paths';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Hypha - Connect an app' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function AuthServerLoginPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireAuthServerHost();
  const raw = await searchParams;
  const intl = await loadAuthIntl({ lang: langParam(raw) });
  // Where to go after signing in when no app is asking: the connected-apps page, or the approval
  // page of an operation (#3010). Nothing else: a path on this host, never another address.
  const next =
    raw.next === CONNECTED_APPS_PAGE
      ? CONNECTED_APPS_PAGE
      : typeof raw.next === 'string' && isApprovalPagePath(raw.next)
      ? raw.next
      : null;
  return (
    <AuthIntlProvider intl={intl}>
      <LoginClient
        next={next}
        // "Use a different account" on an approval page: ends the wallet session first.
        switching={next !== null && raw.switch === '1'}
      />
    </AuthIntlProvider>
  );
}
