'use client';

import * as React from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';

import { showsTabBar } from '@web/lib/white-label/nav';
import { useWhiteLabelMenuItems } from './use-menu-items';

/**
 * Section menu of the frame (the iframe's bare view): a row of tabs under the
 * banner. Same sections as the main app's Space menu, minus the ones that are
 * not served (see the `wl` pages), with hrefs under `/embed`. A mapped host
 * shows the Space's sidebar and phone bottom bar instead (`host-shell.tsx`).
 */
export function WhiteLabelSectionNav({
  spaceSlug,
  coherenceEnabled,
  memoryEnabled,
}: {
  spaceSlug: string;
  coherenceEnabled: boolean;
  memoryEnabled: boolean;
}) {
  const t = useTranslations('Common');
  const { items, ready } = useWhiteLabelMenuItems(spaceSlug, {
    coherenceEnabled,
    memoryEnabled,
  });

  // One visible tab (or none): nothing to choose between, no bar. Below `xl`
  // the same rule counts only the tabs the mobile menu keeps.
  if (!ready || !showsTabBar(items.map((item) => item.key))) return null;
  const mobileBar = showsTabBar(
    items.filter((item) => !item.mobileHidden).map((item) => item.key),
  );

  return (
    <nav
      aria-label={t('overview')}
      className={cn(
        'mt-4 w-full min-w-0 overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        !mobileBar && 'max-xl:hidden',
      )}
    >
      <ul className="flex min-w-max gap-0.5">
        {items.map(({ key, href, label, active, mobileHidden, Icon }) => (
          <li key={key} className={mobileHidden ? 'max-xl:hidden' : undefined}>
            <Link
              href={href}
              scroll={false}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex items-center gap-1.5 px-3 py-2 text-sm [&_svg]:size-3.5 [&_svg]:shrink-0',
                active
                  ? 'border-b-2 border-accent-9 font-medium text-foreground'
                  : 'text-neutral-11 hover:text-foreground',
              )}
            >
              <Icon className="craft-icon" strokeWidth={1.25} aria-hidden />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
