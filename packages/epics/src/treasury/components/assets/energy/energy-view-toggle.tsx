'use client';

import { Home, Zap } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';

export type EnergyView = 'home' | 'collective';

export function EnergyViewToggle({
  value,
  onChange,
}: {
  value: EnergyView;
  onChange: (value: EnergyView) => void;
}) {
  const t = useTranslations('Energy.home');
  const options = [
    { id: 'home' as const, label: t('showHome'), Icon: Home },
    { id: 'collective' as const, label: t('showCollective'), Icon: Zap },
  ];

  return (
    <div
      className="flex items-center gap-1"
      role="group"
      aria-label={t('viewGroup')}
    >
      {options.map(({ id, label, Icon }) => {
        const selected = value === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={selected}
            aria-label={label}
            title={label}
            onClick={() => onChange(id)}
            className={cn(
              'flex size-9 items-center justify-center border-b text-foreground',
              selected
                ? 'border-foreground'
                : 'border-transparent text-muted-foreground',
            )}
          >
            <Icon size={18} strokeWidth={1.75} aria-hidden />
          </button>
        );
      })}
    </div>
  );
}
