'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { Plug } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  ScrollableTabsList,
  Tabs,
  TabsContent,
  TabsTrigger,
} from '@hypha-platform/ui';
import {
  AUTH_SERVER_API_BASE_PATH,
  CONNECTED_APPS_DISCONNECT_PATH,
  CONNECTED_APPS_SPACES_PATH,
  type ClientKind,
  type ScopeCopyKey,
} from '@hypha-platform/auth-server/client';
import { SpacePicker, type PickerSpace } from '../_lib/space-picker';
import { AuthCard, AuthFrame, AuthTitle } from '../_lib/frame';
import { ClientHeader } from '../_lib/client-identity';
import { groupBySubstrate, onOtherSubstrates } from './substrates';

export type AppView = {
  /** The person's consent record id (one app on one substrate): the only handle sent back. */
  id: string;
  /** Same for one app on every substrate it is on (made on the server; never the client id). */
  appKey: string;
  name: string;
  kind: ClientKind;
  host: string;
  /** Link to the app's checked icon on our own host, or null for the initial. */
  iconPath: string | null;
  scopes: { scope: string; copyKey: ScopeCopyKey }[];
  reads: boolean;
  /** Whether "Change spaces" is offered (every channel since #2781 PR 4). */
  spacesEditable: boolean;
  writes: boolean;
  /** A Space's title is null when it is not in `pickerSpaces` (see `AppCard`). */
  spaces: 'all' | { id: number; title: string | null }[] | null;
  /**
   * The channel whose choice the page shows; sent back with a change, so a change never lands on
   * another channel than the one shown (the server answers `app_changed`).
   */
  channelId: string;
  /** The substrate's display name: the tab's label. */
  channelName: string;
  /** The Spaces of the app's channel the person can pick; null when they could not be read. */
  pickerSpaces: PickerSpace[] | null;
  connectedOn: string;
  lastActiveOn: string | null;
  initialSpaces: {
    mode: 'all' | 'spaces';
    chosen: number[];
    keptUnlisted: boolean;
  };
};

type Notice = { kind: 'ok' | 'error'; text: string } | null;

export function ConnectedAppsList({
  personId,
  personName,
  apps: initialApps,
}: {
  personId: string;
  personName: string;
  apps: AppView[];
}) {
  const t = useTranslations('AuthServer');
  const [apps, setApps] = React.useState(initialApps);
  const [notice, setNotice] = React.useState<Notice>(null);
  // The list as it is now (not as it was when an action started): an action reads it after its
  // request comes back.
  const appsNow = React.useRef(apps);
  appsNow.current = apps;
  const groups = groupBySubstrate(apps);
  // Tabs only with more than one substrate: with one the page is the plain list.
  const tabbed = groups.length > 1;
  const [selectedRaw, setSelected] = React.useState<string | null>(null);
  // A tab emptied by a disconnect is gone: fall back to the first one left.
  const selected = groups.some((g) => g.channelId === selectedRaw)
    ? selectedRaw!
    : groups[0]?.channelId ?? '';

  /** Never throws: a network failure is reported like any other failed action. */
  const post = async (
    path: string,
    body: Record<string, unknown>,
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await fetch(`${AUTH_SERVER_API_BASE_PATH}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        credentials: 'same-origin',
        // The account this page showed: an action from another session is refused.
        body: JSON.stringify({ ...body, expected_person: personId }),
      });
      const parsed = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      return { ok: res.ok, error: parsed.error };
    } catch {
      return { ok: false };
    }
  };

  /** One substrate's apps (or every app, while there is one substrate). */
  const renderList = (list: AppView[]) => (
    <ul className="flex flex-col gap-4">
      {list.map((app) => (
        <AppCard
          key={app.id}
          app={app}
          substrate={
            tabbed
              ? {
                  name: app.channelName,
                  others: onOtherSubstrates(apps, app),
                }
              : null
          }
          pickerSpaces={app.pickerSpaces}
          onSaveSpaces={async (value) => {
            setNotice(null);
            const pickerSpaces = app.pickerSpaces;
            const r = await post(CONNECTED_APPS_SPACES_PATH, {
              app: app.id,
              channel: app.channelId,
              space_grants: value,
            });
            if (!r.ok) {
              setNotice({ kind: 'error', text: failure(r.error) });
              return false;
            }
            const titles = new Map(
              (pickerSpaces ?? []).map((s) => [s.id, s.title]),
            );
            setApps((prev) =>
              prev.map((a) =>
                a.id !== app.id
                  ? a
                  : {
                      ...a,
                      spaces:
                        value === 'all'
                          ? 'all'
                          : value.map((id) => ({
                              id,
                              title: titles.get(id) ?? null,
                            })),
                      initialSpaces: {
                        mode: value === 'all' ? 'all' : 'spaces',
                        chosen: value === 'all' ? [] : value,
                        // Spaces not loaded: the saved list stays selectable.
                        keptUnlisted: value !== 'all' && !pickerSpaces,
                      },
                    },
              ),
            );
            setNotice({ kind: 'ok', text: t('apps.saved') });
            return true;
          }}
          onDisconnect={async () => {
            setNotice(null);
            const r = await post(CONNECTED_APPS_DISCONNECT_PATH, {
              app: app.id,
            });
            if (!r.ok) {
              setNotice({ kind: 'error', text: failure(r.error) });
              return;
            }
            const others = onOtherSubstrates(appsNow.current, app);
            setApps((prev) => prev.filter((a) => a.id !== app.id));
            setNotice({
              kind: 'ok',
              text: others
                ? t('apps.disconnectedFrom', {
                    name: app.name,
                    substrate: app.channelName,
                  })
                : t('apps.disconnected', { name: app.name }),
            });
          }}
        />
      ))}
    </ul>
  );

  const failure = (error: string | undefined) =>
    error === 'account_changed'
      ? t('approval.accountChanged')
      : t('apps.failed');

  return (
    <AuthFrame wide>
      <div className="flex flex-col gap-1 px-1 pb-2">
        <AuthTitle>{t('apps.title')}</AuthTitle>
        <p className="text-3 text-foreground">{t('apps.intro')}</p>
        <p className="text-2 text-neutral-11">
          {t('signedInAs', { name: personName })}
        </p>
      </div>
      {notice ? (
        <p
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={
            notice.kind === 'error'
              ? 'border border-error-7 bg-error-2 px-4 py-3 text-2 text-error-11'
              : 'border border-success-7 bg-success-2 px-4 py-3 text-2 text-success-11'
          }
        >
          {notice.text}
        </p>
      ) : null}
      {apps.length === 0 ? (
        <AuthCard className="items-center py-12 text-center">
          <span
            aria-hidden
            className="flex size-11 items-center justify-center border border-border bg-background-2 text-neutral-11"
          >
            <Plug className="size-5" strokeWidth={1.5} />
          </span>
          <p className="text-3 text-neutral-11">{t('apps.empty')}</p>
        </AuthCard>
      ) : (
        <SubstrateTabs
          groups={groups}
          selected={selected}
          onSelect={setSelected}
          label={t('apps.substrates')}
          renderList={renderList}
        />
      )}
    </AuthFrame>
  );
}

/**
 * One tab per substrate; with a single substrate, its list alone (today's page). The tab labels are
 * the substrates' names; the list keeps each tab's apps in the page's order.
 */
function SubstrateTabs({
  groups,
  selected,
  onSelect,
  label,
  renderList,
}: {
  groups: { channelId: string; name: string; apps: AppView[] }[];
  selected: string;
  onSelect: (channelId: string) => void;
  label: string;
  renderList: (list: AppView[]) => React.ReactNode;
}) {
  // The same tree with one substrate or several, and every panel stays mounted (hidden when not
  // selected): a card keeps its state (a Save still running, an open editor) across a tab switch
  // and when a disconnect leaves one substrate.
  const tabbed = groups.length > 1;
  return (
    <Tabs value={selected} onValueChange={onSelect}>
      {tabbed ? (
        <ScrollableTabsList aria-label={label}>
          {groups.map((group) => (
            <TabsTrigger key={group.channelId} value={group.channelId}>
              {group.name}
              <span className="ml-1 text-xs text-muted-foreground">
                ({group.apps.length})
              </span>
            </TabsTrigger>
          ))}
        </ScrollableTabsList>
      ) : null}
      {groups.map((group) => (
        <TabsContent
          key={group.channelId}
          value={group.channelId}
          forceMount
          className={tabbed ? 'data-[state=inactive]:hidden' : 'mt-0'}
          // Without tabs it is the plain list, not a tab panel.
          {...(tabbed
            ? {}
            : {
                role: undefined,
                'aria-labelledby': undefined,
                tabIndex: undefined,
              })}
        >
          {renderList(group.apps)}
        </TabsContent>
      ))}
    </Tabs>
  );
}

function AppCard({
  app,
  substrate,
  pickerSpaces,
  onSaveSpaces,
  onDisconnect,
}: {
  app: AppView;
  /**
   * The substrate of this entry while the page has tabs (null without): the disconnect then says
   * where it applies, and whether the app stays connected on others.
   */
  substrate: { name: string; others: boolean } | null;
  pickerSpaces: PickerSpace[] | null;
  onSaveSpaces: (value: 'all' | number[]) => Promise<boolean>;
  onDisconnect: () => Promise<void>;
}) {
  const t = useTranslations('AuthServer');
  const [editing, setEditing] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [mode, setMode] = React.useState(app.initialSpaces.mode);
  const [chosen, setChosen] = React.useState(
    () => new Set(app.initialSpaces.chosen),
  );
  // The dialog opens from this button (not a dialog trigger): focus returns here when it closes.
  const disconnectRef = React.useRef<HTMLButtonElement>(null);

  const startEditing = () => {
    setMode(app.initialSpaces.mode);
    setChosen(new Set(app.initialSpaces.chosen));
    setConfirming(false);
    setEditing(true);
  };

  // A chosen Space missing from the person's list on this substrate (they left it) is not named: the app cannot act there for them, and the note says what it can read.
  // When the list could not be read at all, no Space can be told apart, so none is named.
  const chosenList =
    app.reads && Array.isArray(app.spaces) && app.spaces.length > 0
      ? app.spaces
      : null;
  const namesUnread = chosenList !== null && pickerSpaces === null;
  const named = chosenList?.filter((s) => s.title !== null) ?? [];
  const gone = namesUnread
    ? []
    : chosenList?.filter((s) => s.title === null) ?? [];
  const spacesText =
    !app.reads || app.spaces === null
      ? t('apps.spacesNone')
      : app.spaces === 'all'
      ? t('consent.spaces.all.title')
      : namesUnread
      ? t('apps.spacesNamesUnread')
      : named.length === 0
      ? t('apps.spacesNone')
      : named.map((s) => s.title).join(', ');

  return (
    <AuthCard as="li" className="gap-3 p-4 sm:p-5">
      <ClientHeader
        name={app.name}
        kind={app.kind}
        host={app.host}
        iconPath={app.iconPath}
        size="md"
        as="h2"
      />

      <div className="flex flex-col gap-2 text-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="sr-only">{t('apps.mayDo')}</span>
          {app.scopes.map((s) => (
            <Badge
              key={s.scope}
              size={1}
              variant="surface"
              colorVariant="neutral"
            >
              {s.copyKey === 'unknown'
                ? t('consent.scopes.unknown.detail').replace(/\.$/, '')
                : t(`consent.scopes.${s.copyKey}.title`)}
            </Badge>
          ))}
        </div>
        <p className="text-foreground">
          <span className="text-neutral-11">{t('apps.spaces')}: </span>
          {spacesText}
        </p>
        {/* Also with an empty choice (public spaces can be read), not without a grant (`null`). */}
        {app.reads && Array.isArray(app.spaces) && !editing ? (
          <p className="text-1 text-neutral-11">
            {t('consent.spaces.explicit.publicToo')}
          </p>
        ) : null}
        {gone.length > 0 ? (
          <p
            className="text-1 text-neutral-11"
            title={gone
              .map((s) => t('apps.spaceNumber', { id: s.id }))
              .join(', ')}
          >
            <span className="text-foreground">
              {t('apps.spacesGone', { count: gone.length })}
            </span>{' '}
            {t('apps.spacesGoneDetail', { count: gone.length, name: app.name })}
          </p>
        ) : null}
        <p className="text-1 text-neutral-11">
          {t('apps.connectedOn', { date: app.connectedOn })}
          {app.lastActiveOn
            ? ` · ${t('apps.lastActive', { date: app.lastActiveOn })}`
            : ''}
        </p>
      </div>

      {editing ? (
        <div className="flex flex-col gap-3 border-t border-border/70 pt-3">
          <SpacePicker
            name={`spaces-${app.id}`}
            title={
              app.writes
                ? t('consent.spaces.titleWithWrite')
                : t('consent.spaces.title')
            }
            pickerSpaces={pickerSpaces}
            mode={mode}
            onModeChange={setMode}
            chosen={chosen}
            onChosenChange={setChosen}
            keptUnlisted={app.initialSpaces.keptUnlisted}
          />
          <p className="text-1 text-neutral-11">{t('apps.whenApplied')}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setEditing(false)}
            >
              {t('apps.cancel')}
            </Button>
            <Button
              disabled={busy || (mode === 'spaces' && chosen.size === 0)}
              onClick={async () => {
                setBusy(true);
                try {
                  const saved = await onSaveSpaces(
                    mode === 'all' ? 'all' : [...chosen],
                  );
                  if (saved) setEditing(false);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {t('apps.save')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {app.reads && app.spacesEditable ? (
            <Button variant="outline" onClick={startEditing}>
              {t('apps.changeSpaces')}
            </Button>
          ) : null}
          <Button
            ref={disconnectRef}
            variant="ghost"
            className="text-error-11 hover:text-error-11"
            onClick={() => setConfirming(true)}
          >
            {t('apps.disconnect')}
          </Button>
        </div>
      )}

      <AlertDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!busy) setConfirming(open);
        }}
      >
        <AlertDialogContent
          viewport="full"
          className="rounded-none"
          onCloseAutoFocus={(event) => {
            // No dialog trigger to return to: put focus back on this card's Disconnect.
            event.preventDefault();
            disconnectRef.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words [font-family:var(--font-family-heading)] font-medium tracking-[-0.03em]">
              {substrate
                ? t('apps.disconnectFromTitle', {
                    name: app.name,
                    substrate: substrate.name,
                  })
                : t('apps.disconnectTitle', { name: app.name })}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-2 leading-relaxed">
              {substrate?.others
                ? t('apps.confirmDisconnectSubstrate', {
                    substrate: substrate.name,
                  })
                : t('apps.confirmDisconnect')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>
              {t('apps.cancel')}
            </AlertDialogCancel>
            <Button
              disabled={busy}
              className="bg-error-9 text-white hover:bg-error-10"
              onClick={async () => {
                setBusy(true);
                try {
                  await onDisconnect();
                } finally {
                  setBusy(false);
                  setConfirming(false);
                }
              }}
            >
              {t('apps.disconnect')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AuthCard>
  );
}
