'use client';

import { useTranslations } from 'next-intl';
import { SIGNAL_SORTS, type SignalSort } from '@hypha-platform/core/client';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

const LABEL_KEY = {
  new: 'signalSortNew',
  'top-voters': 'signalSortTopVoters',
  'top-power': 'signalSortTopPower',
} as const;

export function SignalFeedSortToggle({
  sort,
  onChange,
}: {
  sort: SignalSort;
  onChange: (sort: SignalSort) => void;
}) {
  const t = useTranslations('CoherenceTab');

  return (
    <div
      role="group"
      aria-label={t('signalSortBy')}
      data-testid="signal-sort-tabs"
      className="inline-flex shrink-0 flex-wrap items-center gap-1"
    >
      {SIGNAL_SORTS.map((value) => {
        const active = sort === value;
        return (
          <Button
            key={value}
            type="button"
            variant={active ? 'default' : 'outline'}
            colorVariant="neutral"
            size="sm"
            aria-pressed={active}
            data-testid={`signal-sort-${value}`}
            className={cn(
              'h-7 min-h-0 px-2.5 py-0',
              active &&
                '!bg-foreground !text-background hover:!bg-foreground/90',
            )}
            onClick={() => onChange(value)}
          >
            {t(LABEL_KEY[value])}
          </Button>
        );
      })}
    </div>
  );
}
