'use client';

import Link from 'next/link';
import { Button } from './button';
import { usePathname } from 'next/navigation';
import { cn } from '@hypha-platform/ui-utils';

export type ButtonNavItemProps = {
  href?: string;
  label: string;
  classNames?: string;
  onClick?: React.MouseEventHandler;
  icon?: React.ReactNode;
  disabled?: boolean;
  /** Unread count drawn on the icon. Hidden at 0. */
  badge?: number;
  /** Replaces the visible label in the accessible name when a badge is showing. */
  ariaLabel?: string;
};

export const ButtonNavItem = ({
  href,
  label,
  onClick,
  classNames,
  icon,
  disabled = false,
  badge = 0,
  ariaLabel,
}: ButtonNavItemProps) => {
  const pathname = usePathname();
  // Spaces may link to a specific /dho/{slug}; keep the tab active on any space path.
  const isSpacesHref =
    Boolean(href?.includes('/my-spaces')) ||
    Boolean(href && /\/dho\/[^/?#]+/.test(href));
  const isActive =
    Boolean(href && pathname.includes(href)) ||
    (isSpacesHref && /\/[^/]+\/dho(?:\/|$)/.test(pathname)) ||
    (isSpacesHref && /\/[^/]+\/my-spaces(?:\/|$)/.test(pathname));
  const isCurrentPage = Boolean(
    href && (pathname === href || pathname.startsWith(`${href}/`)),
  );
  const badgeLabel = badge > 99 ? '99+' : String(badge);
  const content = (
    <>
      {icon ? (
        <span className="relative mr-1.5 inline-flex shrink-0 items-center overflow-visible text-current [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:stroke-[1.25]">
          {icon}
          {badge > 0 ? (
            <span
              className="absolute -top-2 -right-2 inline-grid min-h-3 min-w-3 place-items-center bg-foreground px-1 text-[9px] font-medium leading-none tabular-nums text-background"
              aria-hidden
            >
              {badgeLabel}
            </span>
          ) : null}
        </span>
      ) : null}
      {label}
    </>
  );
  return (
    <Button
      key={label}
      variant="ghost"
      colorVariant="neutral"
      className={cn(
        // Ghost draws a full border. Keep only the bottom edge so the active
        // mark is an underline, matching tabs and the side menu.
        'overflow-visible rounded-none border-0 border-b border-transparent bg-transparent shadow-none hover:border-b hover:border-foreground/25 hover:bg-transparent',
        isActive && 'border-accent-9 text-foreground hover:border-accent-9',
        classNames,
      )}
      asChild={!disabled && !!href}
      disabled={disabled}
      aria-busy={disabled}
      aria-current={isCurrentPage ? 'page' : undefined}
      aria-label={
        badge > 0 ? ariaLabel ?? `${label}, ${badgeLabel}` : undefined
      }
      onClick={onClick}
    >
      {!disabled && href ? (
        <Link href={href}>{content}</Link>
      ) : (
        <span>{content}</span>
      )}
    </Button>
  );
};
