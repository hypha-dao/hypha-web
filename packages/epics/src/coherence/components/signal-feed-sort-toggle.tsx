'use client';

import { ArrowUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { SIGNAL_SORTS, type SignalSort } from '@hypha-platform/core/client';
import { Tabs, TabsList, TabsTrigger } from '@hypha-platform/ui';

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
    <Tabs
      value={sort}
      onValueChange={(value) => {
        if ((SIGNAL_SORTS as readonly string[]).includes(value)) {
          onChange(value as SignalSort);
        }
      }}
      className="w-full min-w-0"
    >
      <TabsList
        triggerVariant="switch"
        aria-label={t('signalSortBy')}
        data-testid="signal-sort-tabs"
        className="flex h-10 w-full min-w-0 max-w-full justify-between gap-3 overflow-x-hidden md:w-max md:justify-start"
      >
        {SIGNAL_SORTS.map((value) => (
          <TabsTrigger
            key={value}
            value={value}
            variant="switch"
            data-testid={`signal-sort-${value}`}
            className="min-w-0 shrink overflow-hidden px-0 md:shrink-0 md:px-3"
          >
            <span className="inline-flex min-w-0 items-center gap-1">
              {isTopSort(value) ? (
                <ArrowUp
                  className="size-3 shrink-0"
                  strokeWidth={2.5}
                  aria-hidden
                />
              ) : null}
              <span className="min-w-0 truncate">{t(LABEL_KEY[value])}</span>
            </span>
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
