'use client';

import { LayoutGrid, List } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import type { DocumentFeedLayout } from '../utils/document-feed-layout';

const OPTIONS: Array<{
  value: DocumentFeedLayout;
  labelKey: 'layoutList' | 'layoutCards';
  icon: typeof List;
  testId: string;
}> = [
  {
    value: 'list',
    labelKey: 'layoutList',
    icon: List,
    testId: 'document-layout-list',
  },
  {
    value: 'cards',
    labelKey: 'layoutCards',
    icon: LayoutGrid,
    testId: 'document-layout-cards',
  },
];

export function DocumentFeedLayoutToggle({
  layout,
  onChange,
}: {
  layout: DocumentFeedLayout;
  onChange: (layout: DocumentFeedLayout) => void;
}) {
  const t = useTranslations('AgreementsTab');

  return (
    <div
      role="group"
      aria-label={t('layout')}
      className="inline-flex shrink-0 items-center gap-1"
    >
      {OPTIONS.map((option) => {
        const active = layout === option.value;
        const Icon = option.icon;
        return (
          <Button
            key={option.value}
            type="button"
            variant={active ? 'default' : 'outline'}
            colorVariant="neutral"
            size="sm"
            aria-pressed={active}
            aria-label={t(option.labelKey)}
            data-testid={option.testId}
            className={cn(
              'h-7 min-h-0 gap-0 px-2 py-0 sm:gap-1.5 sm:px-2.5',
              active &&
                '!bg-foreground !text-background hover:!bg-foreground/90',
            )}
            onClick={() => onChange(option.value)}
          >
            <Icon className="size-3.5" aria-hidden />
            <span className="hidden sm:inline">{t(option.labelKey)}</span>
          </Button>
        );
      })}
    </div>
  );
}
