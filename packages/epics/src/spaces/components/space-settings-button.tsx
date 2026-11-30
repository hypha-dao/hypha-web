'use client';

import Link from 'next/link';
import { Settings } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { cn } from '@hypha-platform/ui-utils';
import { spaceSettingsHref } from '../../common/app-navigation-session';

type SpaceSettingsButtonProps = {
  /** Fixed destination. Omit with `lang` and `spaceSlug` to stay on the current screen. */
  href?: string;
  lang?: string;
  spaceSlug?: string;
  /**
   * `hero` stays light for a dark cover image.
   * `chrome` follows the surface: ink on paper, light on a dark ground.
   */
  variant?: 'hero' | 'chrome';
  className?: string;
};

/**
 * Gear icon linking to Space Settings (`select-settings-action`).
 * Icon only — square, no fill, no shadow.
 */
export function SpaceSettingsButton({
  href,
  lang,
  spaceSlug,
  variant = 'chrome',
  className,
}: SpaceSettingsButtonProps) {
  const t = useTranslations('ModalAside');
  const pathname = usePathname();
  const resolvedHref =
    lang && spaceSlug ? spaceSettingsHref(lang, spaceSlug, pathname) : href;
  if (!resolvedHref) return null;

  return (
    <Link
      href={resolvedHref}
      aria-label={t('spaceSettings')}
      title={t('spaceSettings')}
      className={cn(
        'inline-flex shrink-0 items-center justify-center transition-opacity hover:opacity-80',
        variant === 'hero' ? 'text-white' : 'text-foreground',
        className,
      )}
    >
      <Settings className="size-4" strokeWidth={1.75} aria-hidden />
    </Link>
  );
}
