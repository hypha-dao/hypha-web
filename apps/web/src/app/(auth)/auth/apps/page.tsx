import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  initialSpaceChoice,
  isPersonAllowed,
  listConnectedApps,
} from '@hypha-platform/auth-server/server';
import {
  describeScope,
  SCOPES_REQUIRING_SPACES_READ,
} from '@hypha-platform/auth-server/client';
import { requireAuthServerHost } from '../_lib/host-gate';
import { getAuthServer } from '../_lib/server';
import {
  AuthIntlProvider,
  authTranslator,
  langParam,
  loadAuthIntl,
} from '../_lib/intl';
import {
  reachableSpacesForChannel,
  type PickerSpace,
} from '../consent/own-spaces';
import { AuthCard, AuthFrame, AuthStatus } from '../_lib/frame';
import { ConnectedAppsList, type AppView } from './apps-list';
import { CONNECTED_APPS_PAGE } from './paths';
import { appKeys } from './substrates';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Hypha - Connected apps' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const clip = (value: string, max: number) =>
  value.length > max ? `${value.slice(0, max)}...` : value;

const hostOf = (value: string | null | undefined) => {
  try {
    return value ? new URL(value).host : '';
  } catch {
    return '';
  }
};

/**
 * The person's connected AI apps, on the authorization server's own host: what each may do and
 * in which spaces, with "Change spaces" and "Disconnect", one tab per substrate (channel) the
 * person has apps on (#2981; no tabs while there is one). Read on the server for the signed-in
 * person only. Client ids are never sent to the page: an entry is named by its consent record id
 * (one app on one substrate), and an app across substrates by an opaque key made here.
 */
export default async function ConnectedAppsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const config = await requireAuthServerHost();
  const raw = await searchParams;
  const lang = langParam(raw);
  const intl = await loadAuthIntl({ lang });
  const t = authTranslator(intl);
  const server = getAuthServer(config);
  const session = await server.auth.api.getSession({
    headers: new Headers(await headers()),
  });
  if (!session) {
    const login = new URLSearchParams({ next: CONNECTED_APPS_PAGE });
    if (lang) login.set('lang', lang);
    redirect(`/auth/login?${login.toString()}`);
  }
  const personId = session.user.id;
  if (!isPersonAllowed(config, personId)) {
    return (
      <AuthIntlProvider intl={intl}>
        <AuthFrame>
          <AuthCard>
            <AuthStatus
              icon="denied"
              tone="warn"
              title={t('apps.title')}
              message={t('login.denied.notEnabled')}
              detail={t('login.denied.help')}
            />
          </AuthCard>
        </AuthFrame>
      </AuthIntlProvider>
    );
  }

  const apps = await listConnectedApps(server.pool, personId);
  const keys = appKeys(apps.map((app) => app.clientId));
  // Each entry's picker lists the Spaces of its channel (the one its tokens read), read from that
  // channel's own source: once per channel, only for channels with an app that reads spaces. A
  // channel whose list cannot be read gets null (never throws): that tab offers "all my spaces"
  // only, the other tabs are unaffected.
  const readingChannels = [
    ...new Set(apps.filter((a) => a.readsSpaces).map((a) => a.channelId)),
  ];
  const pickerByChannel = new Map<string, PickerSpace[] | null>(
    await Promise.all(
      readingChannels.map(
        async (channelId) =>
          [
            channelId,
            await reachableSpacesForChannel(personId, channelId),
          ] as const,
      ),
    ),
  );
  const date = new Intl.DateTimeFormat(intl.locale, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });

  const views: AppView[] = apps.map((app, index) => {
    const pickerSpaces = app.readsSpaces
      ? pickerByChannel.get(app.channelId) ?? null
      : null;
    const pickerIds = pickerSpaces
      ? pickerSpaces.map((space) => space.id)
      : null;
    // The authorization server names a Space by id only: its title comes from the channel's list.
    // Null when it is not there (the card then explains it rather than show a bare number).
    const titleOf = (space: { id: number; title: string | null }) =>
      space.title ??
      pickerSpaces?.find((p) => p.id === space.id)?.title ??
      null;
    // No stored grant means the app reads nothing: the picker starts with nothing chosen.
    const current =
      app.spaces === null
        ? []
        : app.spaces === 'all'
        ? ('all' as const)
        : app.spaces.map((space) => space.id);
    return {
      id: app.id,
      appKey: keys[index]!,
      name: clip(app.name || hostOf(app.clientId) || t('apps.unnamed'), 80),
      kind: app.kind,
      // The proven host for an app identified by its metadata document; the app's own link for
      // one Hypha registered; nothing for one that registered itself (its link is a claim).
      host:
        app.kind === 'cimd'
          ? hostOf(app.clientId)
          : app.kind === 'registered'
          ? hostOf(app.uri)
          : '',
      iconPath: app.iconPath,
      scopes: app.scopes.map((scope) => ({
        scope,
        copyKey: describeScope(scope).key,
      })),
      reads: app.readsSpaces,
      spacesEditable: app.spacesEditable,
      // Any scope that acts in the chosen spaces (signals, quests) gives the picker its write title.
      writes: app.scopes.some((scope) =>
        (SCOPES_REQUIRING_SPACES_READ as readonly string[]).includes(scope),
      ),
      spaces:
        app.spaces === null || app.spaces === 'all'
          ? app.spaces
          : app.spaces.map((space) => ({
              id: space.id,
              title: titleOf(space),
            })),
      channelId: app.channelId,
      channelName: clip(app.channelName, 60),
      pickerSpaces,
      connectedOn: date.format(app.connectedAt),
      lastActiveOn: app.lastActiveAt ? date.format(app.lastActiveAt) : null,
      initialSpaces: initialSpaceChoice(current, pickerIds),
    };
  });

  return (
    <AuthIntlProvider intl={intl}>
      <ConnectedAppsList
        personId={personId}
        personName={clip(session.user.name, 80)}
        apps={views}
      />
    </AuthIntlProvider>
  );
}
