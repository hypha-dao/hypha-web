import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { isPersonAllowed } from '@hypha-platform/auth-server/server';
import { loadApproval } from '@hypha-platform/core/server';
import { requireAuthServerHost } from '../../../_lib/host-gate';
import { getAuthServer } from '../../../_lib/server';
import {
  AuthIntlProvider,
  authTranslator,
  langParam,
  loadAuthIntl,
} from '../../../_lib/intl';
import { AuthCard, AuthFrame, AuthStatus } from '../../../_lib/frame';
import {
  isApiV2Configured,
  operationApprovalDeps,
} from '../../../../../../lib/api-v2/wiring';
import { approvalPagePath } from '../../_lib/paths';
import { SwitchAccount } from '../../_lib/switch-account';
import { ApproveClient } from '../../_lib/approve-client';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Hypha - Approve' };

type Params = Promise<{ channel: string; operationId: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const clip = (value: string, max: number) =>
  value.length > max ? `${value.slice(0, max)}...` : value;

/**
 * The page where a person approves and signs an operation an app prepared (#3010): on the
 * authorization server's host, with its session, and only while the API exists (404 otherwise).
 * Everything it shows comes from the stored operation and the app's registered profile. Opening it
 * changes nothing: the page then asks for the state through its steps.
 */
export default async function ApproveOperationPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const config = await requireAuthServerHost();
  if (!isApiV2Configured()) notFound();
  const { channel, operationId } = await params;
  const path = approvalPagePath(channel, operationId);
  if (!path) notFound();
  const lang = langParam(await searchParams);
  const intl = await loadAuthIntl({ lang });
  const t = authTranslator(intl);

  const session = await getAuthServer(config).auth.api.getSession({
    headers: new Headers(await headers()),
  });
  if (!session) {
    const login = new URLSearchParams({ next: path });
    if (lang) login.set('lang', lang);
    redirect(`/auth/login?${login.toString()}`);
  }
  const status = (
    title: string,
    message: string,
    detail?: string,
    action?: React.ReactNode,
  ) => (
    <AuthIntlProvider intl={intl}>
      <AuthFrame>
        <AuthCard>
          <AuthStatus
            icon="denied"
            tone="warn"
            title={title}
            message={message}
            detail={detail}
          >
            {action}
          </AuthStatus>
        </AuthCard>
      </AuthFrame>
    </AuthIntlProvider>
  );
  if (!isPersonAllowed(config, session.user.id))
    return status(
      t('operation.title'),
      t('login.denied.notEnabled'),
      t('login.denied.help'),
    );

  const loaded = await loadApproval(
    { channelSlug: channel, operationId, sub: session.user.id },
    operationApprovalDeps,
  );
  if (!loaded.ok) {
    if (loaded.code === 'not_found') notFound();
    if (loaded.code === 'other_person') {
      // The server translator's types take no values; the message has one.
      const withValues = t as unknown as (
        key: string,
        values: Record<string, string>,
      ) => string;
      return status(
        t('operation.title'),
        withValues('operation.otherPerson', {
          name: clip(session.user.name, 80),
        }),
        undefined,
        <SwitchAccount
          channel={channel}
          operationId={operationId}
          lang={lang}
        />,
      );
    }
    return status(t('operation.title'), t('operation.refused.unavailable'));
  }
  return (
    <AuthIntlProvider intl={intl}>
      <ApproveClient
        view={JSON.parse(JSON.stringify(loaded.view))}
        personName={clip(session.user.name, 80)}
      />
    </AuthIntlProvider>
  );
}
