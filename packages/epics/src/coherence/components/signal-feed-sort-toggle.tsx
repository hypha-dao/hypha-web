'use client';

import { ArrowUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { SIGNAL_SORTS, type SignalSort } from '@hypha-platform/core/client';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

const LABEL_KEY = {
  new: 'signalSortNew',
  'top-voters': 'signalSortTopVoters',
  'top-power': 'signalSortTopPower',
} as const;

function isTopSort(value: SignalSort): boolean {
  return value === 'top-voters' || value === 'top-power';
}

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
      className="flex w-full min-w-0 flex-nowrap items-center gap-1"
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
              'h-7 min-h-0 min-w-0 flex-1 px-1.5 py-0 text-[11px] tracking-wide sm:flex-none sm:px-2.5 sm:text-1',
              active &&
                '!bg-foreground !text-background hover:!bg-foreground/90',
            )}
            onClick={() => onChange(value)}
          >
            <span className="inline-flex max-w-full items-center justify-center gap-0.5 truncate">
              {isTopSort(value) ? (
                <ArrowUp
                  className="size-3 shrink-0 sm:size-3.5"
                  strokeWidth={2.5}
                  aria-hidden
                />
              ) : null}
              <span className="truncate">{t(LABEL_KEY[value])}</span>
            </span>
          </Button>
        );
      })}
    </div>
  );
}
