'use client';

import type { ReactNode } from 'react';
import { UserIcon, UsersIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';

export type EnergyView = 'home' | 'collective';

function ViewOption({
  active,
  label,
  onClick,
  icon,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  icon: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'flex min-w-[3.25rem] flex-col items-center gap-1 text-[12px] leading-none',
        active
          ? 'text-foreground'
          : 'text-muted-foreground hover:text-foreground',
      )}
    >
      <span
        className="inline-flex size-5 items-center justify-center"
        aria-hidden
      >
        {icon}
      </span>
      <span
        className={cn(
          'underline-offset-4',
          active ? 'underline decoration-foreground/40' : 'no-underline',
        )}
      >
        {label}
      </span>
    </button>
  );
}

/**
 * Home (one person) and collective (two people) view switch. Labels sit under
 * the icons so the control can sit on the title row without adding height above it.
 */
export function EnergyViewToggle({
  value,
  onChange,
  collectiveLabel,
}: {
  value: EnergyView;
  onChange: (value: EnergyView) => void;
  /** The space's own word for the detailed view, such as Community. */
  collectiveLabel: string;
}) {
  const t = useTranslations('Energy.home');

  return (
    <div
      className="flex shrink-0 items-start gap-3"
      role="group"
      aria-label={t('viewGroup')}
    >
      <ViewOption
        active={value === 'home'}
        label={t('showHome')}
        onClick={() => onChange('home')}
        icon={<UserIcon size={20} strokeWidth={1.75} />}
      />
      <ViewOption
        active={value === 'collective'}
        label={collectiveLabel}
        onClick={() => onChange('collective')}
        icon={<UsersIcon size={20} strokeWidth={1.75} />}
      />
    </div>
  );
}
