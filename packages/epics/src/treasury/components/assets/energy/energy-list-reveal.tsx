'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';

/** First paint on mobile: keep community lists short, expand on demand. */
export const ENERGY_LIST_PREVIEW = 5;

export function useEnergyListReveal<T>(
  items: readonly T[],
  limit = ENERGY_LIST_PREVIEW,
) {
  const [expanded, setExpanded] = React.useState(false);
  const hidden = Math.max(0, items.length - limit);
  const visible = expanded || hidden === 0 ? items : items.slice(0, limit);

  React.useEffect(() => {
    setExpanded(false);
  }, [items.length, limit]);

  return {
    visible,
    expanded,
    hidden,
    canToggle: hidden > 0,
    toggle: () => setExpanded((value) => !value),
  } as const;
}

export function EnergyListRevealButton({
  hidden,
  expanded,
  onToggle,
}: {
  hidden: number;
  expanded: boolean;
  onToggle: () => void;
}) {
  const t = useTranslations('Energy.shared');
  if (hidden <= 0) return null;

  return (
    <div className="flex justify-center pt-1">
      <button
        type="button"
        className="rounded-none px-2 py-1.5 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        onClick={onToggle}
      >
        {expanded ? t('showLess') : t('showMoreCount', { count: hidden })}
      </button>
    </div>
  );
}
