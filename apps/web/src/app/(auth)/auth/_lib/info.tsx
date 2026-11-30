'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { Info as InfoIcon } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

/**
 * The (i) next to an item: the longer explanation opens on click or tap (a popover, so it works on
 * a phone too). Always placed outside the control it explains, so opening it never selects anything.
 */
export function Info({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const t = useTranslations('AuthServer');
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-auth-info=""
          aria-label={t('moreInfo')}
          className={cn(
            'inline-flex size-7 shrink-0 items-center justify-center text-neutral-10 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            className,
          )}
        >
          <InfoIcon className="size-4" strokeWidth={1.5} aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-label={t('moreInfo')}
        align="end"
        collisionPadding={16}
        className="w-80 max-w-[calc(100vw-2rem)] rounded-none p-3 text-2 leading-snug"
      >
        {children}
      </PopoverContent>
    </Popover>
  );
}

/** Splits a translated text into its sentences, so the (i) reads as short points, not a paragraph. */
export function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=\S)/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The points of an (i): one per sentence of each text given, in order. */
export function InfoPoints({
  texts,
  tone,
}: {
  texts: string[];
  /** Points from a warning text read in the warning colour. */
  tone?: (index: number) => 'warn' | undefined;
}) {
  const points = texts.flatMap((text, i) =>
    sentences(text).map((s) => ({ s, warn: tone?.(i) === 'warn' })),
  );
  return (
    <ul className="flex list-disc flex-col gap-1.5 pl-4 marker:text-neutral-9">
      {points.map(({ s, warn }, i) => (
        <li key={i} className={warn ? 'text-warning-11' : undefined}>
          {s}
        </li>
      ))}
    </ul>
  );
}
