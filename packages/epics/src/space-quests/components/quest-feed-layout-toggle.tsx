'use client';

import { LayoutGrid, List } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import type { QuestFeedLayout } from '../utils/quest-feed-layout';

const OPTIONS: Array<{
  value: QuestFeedLayout;
  labelKey: 'layoutList' | 'layoutCards';
  icon: typeof List;
  testId: string;
}> = [
  {
    value: 'list',
    labelKey: 'layoutList',
    icon: List,
    testId: 'quest-layout-list',
  },
  {
    value: 'cards',
    labelKey: 'layoutCards',
    icon: LayoutGrid,
    testId: 'quest-layout-cards',
  },
];

export function QuestFeedLayoutToggle({
  layout,
  onChange,
}: {
  layout: QuestFeedLayout;
  onChange: (layout: QuestFeedLayout) => void;
}) {
  const t = useTranslations('SpaceQuests');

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
              'size-7 min-h-7 min-w-7 shrink-0 gap-0 p-0',
              active &&
                '!bg-foreground !text-background hover:!bg-foreground/90',
            )}
            onClick={() => onChange(option.value)}
          >
            <Icon className="size-3.5" aria-hidden />
          </Button>
        );
      })}
    </div>
  );
}
