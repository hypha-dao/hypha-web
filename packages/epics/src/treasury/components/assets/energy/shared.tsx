'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { UtilityPoleIcon } from 'lucide-react';
import { cn } from '@hypha-platform/ui-utils';
import { PersonAvatar } from '../../../../people/components/person-avatar';
import type { EnergyPerson } from './use-energy-people';
import { personDisplayName, shortAddr } from './format';
import { ENERGY_PALETTE } from './energy-palette';
import { AnimatedSourceIcon } from './animated-source-icons';

/** Placeholder until grid-operator profiles are wired to on-chain roles. */
export const GridOperatorCard = ({ right }: { right?: React.ReactNode }) => {
  const t = useTranslations('Energy.shared');
  return (
    <div className="craft-card flex items-center gap-2.5 border-border/50 p-2.5 sm:gap-3 sm:p-3">
      <span
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
        style={{
          backgroundColor: `${ENERGY_PALETTE[2]}22`,
          color: ENERGY_PALETTE[2],
        }}
      >
        <UtilityPoleIcon className="h-5 w-5" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-2 font-medium tracking-tight text-foreground">
          {t('gridOperatorName')}
        </p>
        <p className="craft-meta truncate">{t('gridOperatorSubtitle')}</p>
      </div>
      {right ? (
        <div className="min-w-0 max-w-[46%] shrink-0 text-right sm:max-w-[42%]">
          {right}
        </div>
      ) : null}
    </div>
  );
};

export const StatCard = ({
  label,
  value,
  hint,
  accent = '#5b9dff',
  icon,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  accent?: string;
  icon?: React.ReactNode;
}) => (
  <div className="craft-card relative overflow-hidden border-border/50 p-3 sm:p-3.5">
    <span
      className="absolute inset-x-0 top-0 h-px"
      style={{ backgroundColor: accent }}
    />
    <div className="flex items-start justify-between gap-2">
      <p className="craft-meta">{label}</p>
      {icon ? (
        <span style={{ color: accent }} className="opacity-70">
          {icon}
        </span>
      ) : null}
    </div>
    <p
      className="mt-1 text-[22px] font-light leading-none tracking-normal text-foreground sm:text-4 sm:font-semibold sm:tracking-tight"
      style={{ fontFamily: 'var(--font-family-heading)' }}
    >
      {value}
    </p>
    {hint ? <p className="craft-meta mt-0.5">{hint}</p> : null}
  </div>
);

export const EnergyPersonCard = ({
  address,
  person,
  personId,
  isLoading,
  right,
  subtitle,
  displayName: displayNameProp,
  avatarUrl: avatarUrlProp,
}: {
  address: string;
  person?: EnergyPerson | null;
  personId?: number;
  isLoading?: boolean;
  right?: React.ReactNode;
  subtitle?: React.ReactNode;
  displayName?: string;
  avatarUrl?: string;
}) => {
  const name =
    displayNameProp ?? personDisplayName(person) ?? shortAddr(address);
  const avatarSrc = avatarUrlProp ?? person?.avatarUrl ?? undefined;
  return (
    <div className="craft-card flex items-center gap-2.5 border-border/50 p-2.5 sm:gap-3 sm:p-3">
      <PersonAvatar
        avatarSrc={avatarSrc}
        userName={name}
        size="md"
        shape="circle"
        isLoading={isLoading}
        personId={personId ?? person?.id}
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-2 font-medium tracking-tight text-foreground">
          {name}
        </p>
        {subtitle ?? (
          <p className="craft-meta truncate">
            {person?.nickname ? `@${person.nickname}` : shortAddr(address)}
          </p>
        )}
      </div>
      {right ? (
        <div className="min-w-0 max-w-[46%] shrink-0 text-right sm:max-w-[42%]">
          {right}
        </div>
      ) : null}
    </div>
  );
};

export const SourceCard = ({
  label,
  type,
  basePrice,
  active,
  accent,
}: {
  label: string;
  type: string;
  basePrice: string;
  active: boolean;
  accent: string;
}) => {
  const t = useTranslations('Energy.shared');
  const typeLabel =
    type === 'SOLAR'
      ? t('sourceTypeSolar')
      : type === 'BATTERY'
      ? t('sourceTypeBattery')
      : type;
  return (
    <div className="craft-card flex items-center gap-2.5 border-border/50 p-2.5 sm:gap-3 sm:p-3">
      <AnimatedSourceIcon type={type} accent={accent} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-2 font-medium tracking-tight text-foreground">
          {label}
        </p>
        <p className="craft-meta">{typeLabel}</p>
      </div>
      <div className="min-w-0 shrink-0 text-right">
        <p className="craft-meta">{t('basePerKwh')}</p>
        <p className="text-2 font-medium tabular-nums text-foreground">
          {basePrice}
        </p>
        <span
          className={cn(
            'mt-0.5 inline-block px-0 text-[11px] font-medium',
            active ? 'text-success-11' : 'text-muted-foreground',
          )}
        >
          {active ? t('active') : t('inactive')}
        </span>
      </div>
    </div>
  );
};

export const SectionTitle = ({
  title,
  description,
  right,
}: {
  title: string;
  description?: string;
  right?: React.ReactNode;
}) => (
  <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end sm:justify-between sm:gap-3">
    <div className="min-w-0">
      <h3
        className="text-[17px] font-medium leading-snug tracking-[-0.01em] text-foreground sm:text-3"
        style={{ fontFamily: 'var(--font-family-heading)' }}
      >
        {title}
      </h3>
      {description ? (
        <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground sm:text-1">
          {description}
        </p>
      ) : null}
    </div>
    {right ? <div className="shrink-0">{right}</div> : null}
  </div>
);
