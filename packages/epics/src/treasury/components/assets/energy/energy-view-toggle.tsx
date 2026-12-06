'use client';

import { useTranslations } from 'next-intl';

export type EnergyView = 'home' | 'collective';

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
  const showingHome = value === 'home';
  const label = showingHome ? collectiveLabel : t('showHome');

  return (
    <button
      type="button"
      onClick={() => onChange(showingHome ? 'collective' : 'home')}
      className="text-sm font-medium text-foreground underline decoration-foreground/40 underline-offset-4 hover:decoration-foreground"
    >
      {label}
    </button>
  );
}
