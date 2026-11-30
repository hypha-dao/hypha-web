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
import { Info } from './info';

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
 * Who is asking, as one badge. The badge only says what Hypha checked:
 * - registered (Hypha added the app): "Added by Hypha", and its address when it has one;
 * - CIMD (the app proved the address it runs from): a check and that address, never a name
 *   without it, since the name and details are whatever that address says;
 * - DCR (the app registered itself and chose its name): no badge, "Unverified name".
 * The (i) says the same in words.
 */
export function ClientIdentity({
  kind,
  host,
}: {
  kind: ClientKind;
  /** Proven address for CIMD; the app's own address for a registered app; ignored for DCR. */
  host: string;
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
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      {badge.kind === 'registered' ? (
        <Badge variant="surface" colorVariant="accent" className="gap-1">
          <ShieldCheck className="size-3.5" strokeWidth={1.75} aria-hidden />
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
        <span className="break-all text-1 text-neutral-11">{badge.host}</span>
      ) : null}
      <Info>{t(`identity.info.${copy.key}`, { host: copy.values.host })}</Info>
    </div>
  );
}
