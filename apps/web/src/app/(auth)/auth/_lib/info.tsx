'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { Info as InfoIcon } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@hypha-platform/ui';

/**
 * The (i) next to an item: the longer explanation opens on click or tap (a popover, so it works on
 * a phone too). Kept outside any <label>, so opening it never ticks a box.
 */
export function Info({ children }: { children: React.ReactNode }) {
  const t = useTranslations('AuthServer');
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-auth-info=""
          aria-label={t('moreInfo')}
          className="inline-flex size-6 shrink-0 items-center justify-center text-neutral-10 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <InfoIcon className="size-4" strokeWidth={1.5} aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={16}
        className="w-80 max-w-[calc(100vw-2rem)] rounded-none text-2 leading-relaxed"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}
