'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { Check, ShieldCheck } from 'lucide-react';
import { Badge } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import {
  badgeForClient,
  describeClient,
  type ClientKind,
} from '@hypha-platform/auth-server/client';
import { Info, InfoPoints } from './info';

/**
 * The app's mark: its initial. (A logo can replace it later, but only from a source Hypha trusts
 * for that app: never one an app claimed for itself.)
 */
export function ClientMark({
  name,
  size = 'lg',
}: {
  name: string;
  size?: 'lg' | 'md';
}) {
  const initial = (Array.from(name.trim())[0] ?? '?').toUpperCase();
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center border border-border bg-background-2 [font-family:var(--font-family-heading)] font-medium text-foreground',
        size === 'lg' ? 'size-12 text-6' : 'size-10 text-5',
      )}
    >
      {initial}
    </span>
  );
}

/**
 * The app's header: its mark, its name and one badge for who is asking, and the (i) in the corner.
 * The badge only says what Hypha checked (`badgeForClient`):
 * - registered (Hypha added the app): "Added by Hypha", and its address when it has one;
 * - CIMD (the app's details are published at its client-id address): a check and that address,
 *   never a name without it;
 * - DCR (the app registered itself and chose its name): no badge, "Unverified name".
 */
export function ClientHeader({
  name,
  kind,
  host,
  size = 'lg',
  as: Title = 'h1',
}: {
  name: string;
  kind: ClientKind;
  /** The CIMD client-id address; the app's own address for a registered app; ignored for DCR. */
  host: string;
  size?: 'lg' | 'md';
  as?: 'h1' | 'h2';
}) {
  const t = useTranslations('AuthServer');
  const badge = badgeForClient({ kind, host });
  // The (i) explains the badge actually shown: an app shown as unverified gets the DCR words.
  const copy = describeClient({
    kind: badge.kind === 'unverified' ? 'dcr' : kind,
    name: '',
    host,
    redirectHost: '',
  });
  return (
    <header className="flex items-center gap-3">
      <ClientMark name={name} size={size} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <Title
          className={cn(
            'break-words [font-family:var(--font-family-heading)] font-medium leading-tight tracking-[-0.03em] text-foreground',
            size === 'lg' ? 'text-6' : 'text-4',
          )}
        >
          {name}
        </Title>
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          {badge.kind === 'registered' ? (
            <Badge variant="surface" colorVariant="accent" className="gap-1">
              <ShieldCheck
                className="size-3.5"
                strokeWidth={1.75}
                aria-hidden
              />
              {t('identity.registered')}
            </Badge>
          ) : badge.kind === 'domain' ? (
            <Badge variant="outline" colorVariant="success" className="gap-1">
              <Check className="size-3.5" strokeWidth={2} aria-hidden />
              <span className="break-all">{badge.host}</span>
            </Badge>
          ) : (
            <Badge variant="surface" colorVariant="neutral">
              {t('identity.unverified')}
            </Badge>
          )}
          {badge.kind === 'registered' && badge.host ? (
            <span className="break-all text-1 text-neutral-11">
              {badge.host}
            </span>
          ) : null}
        </div>
      </div>
      <Info className="-mr-1.5 self-start">
        <InfoPoints
          texts={[t(`identity.info.${copy.key}`, { host: copy.values.host })]}
        />
      </Info>
    </header>
  );
}
