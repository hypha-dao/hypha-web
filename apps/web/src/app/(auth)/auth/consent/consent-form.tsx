'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { TriangleAlert } from 'lucide-react';
import { Badge, Button, Checkbox } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import {
  AUTH_SERVER_API_BASE_PATH,
  SCOPES_REQUIRING_SPACES_READ,
  type ClientKind,
  type ScopeCopyKey,
} from '@hypha-platform/auth-server/client';
import { SpacePicker, type PickerSpace } from '../_lib/space-picker';
import { AuthCard, AuthFrame, AuthTitle } from '../_lib/frame';
import { ClientIdentity, ClientMark } from '../_lib/client-identity';
import { Info } from '../_lib/info';

type Scope = {
  scope: string;
  copyKey: ScopeCopyKey;
  defaultGranted: boolean;
  warn: boolean;
};

/** Scopes that act in the spaces chosen under `spaces:read`: only offered while it is ticked. */
const needsSpacesRead = (scope: string) =>
  (SCOPES_REQUIRING_SPACES_READ as readonly string[]).includes(scope);

/** Scopes that start unticked are a separate choice: shown as optional. */
const isOptional = (s: Scope) => !s.defaultGranted;

export function ConsentForm({
  oauthQuery,
  personId,
  personName,
  client,
  scopes,
  pickerSpaces,
  initialSpaces,
}: {
  oauthQuery: string;
  personId: string;
  personName: string;
  client: {
    kind: ClientKind;
    name: string;
    host: string;
    redirectHost: string;
  };
  scopes: Scope[];
  /** Spaces the person can pick; null = could not be read (only "all my spaces" is offered). */
  pickerSpaces: PickerSpace[] | null;
  /**
   * Where the picker starts (`initialSpaceChoice`): "all" for a new connection, the stored list for
   * an app that is already connected. `keptUnlisted`: the stored list is kept although the spaces
   * could not be loaded, so an approval does not widen it to "all".
   */
  initialSpaces: {
    mode: 'all' | 'spaces';
    chosen: number[];
    keptUnlisted: boolean;
  };
}) {
  const t = useTranslations('AuthServer');
  const [granted, setGranted] = React.useState<Set<string>>(
    () => new Set(scopes.filter((s) => s.defaultGranted).map((s) => s.scope)),
  );
  // Which spaces the app may read. "All" is a separate choice that also covers spaces joined later
  // (it is not "tick everything"). A connected app starts on what it has now.
  const [mode, setMode] = React.useState<'spaces' | 'all'>(initialSpaces.mode);
  const [chosen, setChosen] = React.useState<Set<number>>(
    () => new Set(initialSpaces.chosen),
  );
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');

  const toggle = (scope: string, on: boolean) =>
    setGranted((prev) => {
      const next = new Set(prev);
      if (on) next.add(scope);
      else next.delete(scope);
      // Unticking the read scope also unticks what acts in the spaces chosen under it.
      if (!on && scope === 'spaces:read')
        for (const other of prev)
          if (needsSpacesRead(other)) next.delete(other);
      return next;
    });

  const submit = async (accept: boolean) => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch(`${AUTH_SERVER_API_BASE_PATH}/oauth2/consent`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          accept,
          scope: accept ? [...granted].join(' ') : undefined,
          // Without the read scope there is nothing to limit; the resource checks the scope too.
          space_grants: accept
            ? !granted.has('spaces:read') || mode === 'all'
              ? 'all'
              : [...chosen]
            : undefined,
          oauth_query: oauthQuery,
          // The account this page showed: an approval from another session is refused.
          expected_person: personId,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };
      if (body.url) {
        window.location.assign(body.url);
        return;
      }
      // Another account signed in (another tab) after this page was shown: nothing was saved.
      if (body.error === 'account_changed') {
        setError(t('approval.accountChanged'));
        setBusy(false);
        return;
      }
      // The signed approval link ran out while the page was open.
      if (body.error === 'invalid_signature') {
        setError(t('approval.expired'));
        setBusy(false);
        return;
      }
      setError(t('consent.failed'));
    } catch {
      setError(t('consent.failed'));
    }
    setBusy(false);
  };

  const hasRead = scopes.some(
    (s) => s.scope !== 'offline_access' && granted.has(s.scope),
  );
  const showPicker = granted.has('spaces:read');
  const needsSpaces = showPicker && mode === 'spaces' && chosen.size === 0;

  return (
    <AuthFrame>
      <AuthCard>
        {/* Who is asking: the name, what Hypha checked about it, and who is signed in. */}
        <header className="flex items-start gap-4">
          <ClientMark name={client.name} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <AuthTitle className="break-words">{client.name}</AuthTitle>
            <ClientIdentity kind={client.kind} host={client.host} />
          </div>
        </header>
        <div className="flex flex-col gap-1">
          <p className="text-3 text-foreground">{t('consent.wantsAccess')}</p>
          <p className="text-2 text-neutral-11">
            {t('signedInAs', { name: personName })}
          </p>
        </div>

        {/* What it may do: one line each; the long text is behind the (i). */}
        <section className="flex flex-col">
          <h2 className="pb-1 text-2 text-neutral-11">{t('consent.asking')}</h2>
          <ul className="flex flex-col divide-y divide-border/70">
            {scopes.map((s) => {
              const id = `scope-${s.scope}`;
              const disabled =
                needsSpacesRead(s.scope) && !granted.has('spaces:read');
              return (
                <li
                  key={s.scope}
                  className={cn(
                    'flex items-start gap-3 py-3',
                    disabled && 'opacity-60',
                  )}
                >
                  <Checkbox
                    id={id}
                    className="mt-0.5"
                    checked={granted.has(s.scope)}
                    disabled={disabled}
                    onCheckedChange={(v) => toggle(s.scope, v === true)}
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <label
                        htmlFor={id}
                        className="text-3 font-medium text-foreground"
                      >
                        {s.copyKey === 'unknown'
                          ? s.scope
                          : t(`consent.scopes.${s.copyKey}.title`)}
                      </label>
                      {isOptional(s) ? (
                        <Badge
                          size={0}
                          variant="outline"
                          colorVariant="neutral"
                        >
                          {t('consent.optional')}
                        </Badge>
                      ) : null}
                    </div>
                    {s.copyKey === 'spacesRead' ? (
                      <p className="text-2 text-neutral-11">
                        {t('consent.scopes.spacesRead.summary')}
                      </p>
                    ) : null}
                    {s.warn ? (
                      <p
                        role="note"
                        className="flex items-start gap-1.5 text-2 text-warning-11"
                      >
                        <TriangleAlert
                          className="mt-0.5 size-3.5 shrink-0"
                          strokeWidth={1.75}
                          aria-hidden
                        />
                        {t('consent.caution')}
                      </p>
                    ) : null}
                  </div>
                  <Info>
                    <p>{t(`consent.scopes.${s.copyKey}.detail`)}</p>
                    {s.warn ? (
                      <p className="mt-2 text-warning-11">
                        {t(`consent.scopes.${s.copyKey}.warning`)}
                      </p>
                    ) : null}
                  </Info>
                </li>
              );
            })}
          </ul>
        </section>

        {showPicker ? (
          <SpacePicker
            name="space-mode"
            title={
              [...granted].some(needsSpacesRead)
                ? t('consent.spaces.titleWithWrite')
                : t('consent.spaces.title')
            }
            pickerSpaces={pickerSpaces}
            mode={mode}
            onModeChange={setMode}
            chosen={chosen}
            onChosenChange={setChosen}
            keptUnlisted={initialSpaces.keptUnlisted}
          />
        ) : null}

        {/* Where the person goes next, and the decision. */}
        <footer className="flex flex-col gap-4 border-t border-border/70 pt-5">
          <div className="flex flex-col gap-1 text-2 text-neutral-11">
            <p className="break-words">
              {t.rich('consent.backTo', {
                place: client.redirectHost,
                strong: (chunks) => (
                  <strong className="break-all font-medium text-foreground">
                    {chunks}
                  </strong>
                ),
              })}
            </p>
            <p>{t('consent.onlyYours')}</p>
          </div>
          {error ? (
            <p role="alert" className="text-2 text-error-11">
              {error}
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              onClick={() => void submit(false)}
              disabled={busy}
            >
              {t('consent.deny')}
            </Button>
            <Button
              onClick={() => void submit(true)}
              disabled={busy || !hasRead || needsSpaces}
            >
              {t('consent.approve')}
            </Button>
          </div>
        </footer>
      </AuthCard>
    </AuthFrame>
  );
}
