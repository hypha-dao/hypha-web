'use client';

import * as React from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Building2, LayoutGrid, Network, PenLine, Users } from 'lucide-react';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import {
  resolveSpaceNounLabel,
  sanitizeSpaceNoun,
  type SpaceNounKind,
} from '@hypha-platform/core/space/screen-layout';
import {
  OptimizedAvatarImage,
  focusNounTabLabel,
  splitFocusMobileSections,
} from '@hypha-platform/epics';
import { Avatar, MenuTop } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import { sectionHref } from '@web/lib/white-label/link';
import { showsTabBar } from '@web/lib/white-label/nav';
import { WhiteLabelProfileMenu } from './profile-menu';
import {
  useWhiteLabelMenuItems,
  type WhiteLabelMenuItem,
} from './use-menu-items';
import { useWhiteLabel } from './white-label-provider';

/** Same marks as the Space naming choice in the Space's settings. */
const NOUN_ICONS: Record<SpaceNounKind, typeof LayoutGrid> = {
  space: LayoutGrid,
  community: Users,
  organisation: Building2,
  ecosystem: Network,
  other: PenLine,
};

/**
 * Chrome sizes, as in the main app's Focus view. The bottom bar is fixed, so
 * the page keeps room for it through `--mobile-tab-offset` (the same variable
 * the main app uses).
 */
const TAB_BAR_PX = 68;
const SUB_NAV_PX = 52;
const SURFACE_CLASS = 'bg-background-2 dark:bg-background-5';

export type WhiteLabelHostShellProps = {
  spaceSlug: string;
  /** The Space's own name and logo (no Hypha branding on a host). */
  title: string;
  logoUrl: string;
  /** Sign in / out in the profile menu: a host with login settings. */
  showAuthControl: boolean;
  /**
   * Decided on the server from the tabs the client and the Space show (one
   * item or none: no menu), so the sidebar's column is there from the first
   * paint. The menu still hides itself when availability leaves one item.
   */
  hasMenu: boolean;
  coherenceEnabled: boolean;
  memoryEnabled: boolean;
  children: React.ReactNode;
};

/**
 * What a mapped host draws around the Space: the main app's per-Space Focus
 * view under the partner's URL. A top bar (the Space's logo and name, the
 * profile menu), the Space's sidebar from `xl`, and below `xl` the icon bottom
 * bar. Cross-Space controls (other Spaces, search, notifications, create, AI,
 * messages) do not exist here. The frame (iframe) does not use this: it keeps
 * its bare view.
 *
 * The menu comes from `useWhiteLabelMenuItems`, the one source also used by
 * the frame's tab row; only the presentation differs.
 */
export function WhiteLabelHostShell({
  spaceSlug,
  title,
  logoUrl,
  showAuthControl,
  hasMenu,
  coherenceEnabled,
  memoryEnabled,
  children,
}: WhiteLabelHostShellProps) {
  const ctx = useWhiteLabel();
  const { items, ready } = useWhiteLabelMenuItems(spaceSlug, {
    coherenceEnabled,
    memoryEnabled,
  });
  const homeHref = ctx ? sectionHref(ctx, items[0]?.key ?? 'overview') : '#';
  const menuOn = ready && showsTabBar(items.map((item) => item.key));
  const mobileItems = items.filter((item) => !item.mobileHidden);
  const mobileOn = ready && showsTabBar(mobileItems.map((item) => item.key));

  return (
    <div data-wl-host-shell className="flex min-h-screen w-full flex-col">
      <div className="sticky top-0 z-40 shrink-0 bg-page-background">
        <MenuTop
          logoHref={homeHref}
          logoNode={<SpaceMark title={title} logoUrl={logoUrl} />}
          trailingAction={
            <WhiteLabelProfileMenu showAuthControl={showAuthControl} />
          }
          showMobileHamburger={false}
        />
      </div>
      <div className="flex min-h-0 w-full min-w-0 flex-1">
        {hasMenu ? (
          <WhiteLabelSidebar
            items={menuOn ? items : []}
            hidden={ready && !menuOn}
          />
        ) : null}
        <div
          className={cn(
            'min-w-0 flex-1',
            mobileOn && 'max-xl:pb-[var(--mobile-tab-offset,0px)]',
          )}
        >
          {children}
        </div>
      </div>
      {mobileOn ? (
        <WhiteLabelBottomBar spaceSlug={spaceSlug} items={mobileItems} />
      ) : null}
    </div>
  );
}

/** The Space's own logo and name where the main app shows its wordmark. */
function SpaceMark({ title, logoUrl }: { title: string; logoUrl: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <Avatar className="!h-[36px] !w-[36px] shrink-0">
        <OptimizedAvatarImage
          src={logoUrl}
          alt=""
          pixelSize={36}
          className="object-cover"
        />
      </Avatar>
      <span
        className="min-w-0 max-w-[min(14rem,45vw)] truncate text-3 font-medium tracking-tight text-foreground"
        title={title}
      >
        {title}
      </span>
    </span>
  );
}

/**
 * The Space's section menu as a rail of icons from `xl` up, like the main
 * app's collapsed Focus rail (same width, 40px icon column, active underline).
 * It takes its column on the server's word so the page does not shift.
 */
function WhiteLabelSidebar({
  items,
  hidden,
}: {
  items: WhiteLabelMenuItem[];
  hidden: boolean;
}) {
  const t = useTranslations('Common');
  if (hidden) return null;
  return (
    <aside
      data-wl-sidebar
      className={cn(
        'sticky top-[70px] hidden h-[calc(100vh-70px)] w-[72px] shrink-0 flex-col self-start overflow-y-auto border-r border-border xl:flex [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        SURFACE_CLASS,
      )}
    >
      <nav aria-label={t('overview')} className="p-2">
        <ul className="flex flex-col gap-2">
          {items.map(({ key, href, label, active, Icon }) => (
            <li key={key}>
              <Link
                href={href}
                scroll={false}
                aria-label={label}
                title={label}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex h-10 w-full items-center justify-center border-b border-transparent text-foreground transition-colors [&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:stroke-[1.25]',
                  active
                    ? 'border-accent-9'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <Icon className="craft-icon" strokeWidth={1.25} aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  );
}

/**
 * The phone (and tablet) bar, below `xl`: the first `FOCUS_MOBILE_ROOT_SLOTS`
 * screens as icon tabs; with more, the Space-name tab opens the rest on a
 * second row (the main app's Focus rules, `splitFocusMobileSections`).
 */
function WhiteLabelBottomBar({
  spaceSlug,
  items,
}: {
  spaceSlug: string;
  items: WhiteLabelMenuItem[];
}) {
  const t = useTranslations('Common');
  const tSpaces = useTranslations('Spaces');
  const ctx = useWhiteLabel();
  const { space } = useSpaceBySlug(spaceSlug);
  const { root, more } = splitFocusMobileSections(items);
  const firstMore = more[0];
  const moreActive = more.some((item) => item.active);
  const secondary = moreActive ? more : [];

  React.useEffect(() => {
    const px = TAB_BAR_PX + (secondary.length > 0 ? SUB_NAV_PX : 0);
    document.documentElement.style.setProperty(
      '--mobile-tab-offset',
      `calc(${px}px + env(safe-area-inset-bottom, 0px))`,
    );
    return () => {
      document.documentElement.style.removeProperty('--mobile-tab-offset');
    };
  }, [secondary.length]);

  const noun = sanitizeSpaceNoun(space?.screenLayout?.noun);
  const nounLabel = focusNounTabLabel(
    noun.kind,
    noun.kind === 'other'
      ? resolveSpaceNounLabel(noun, ctx?.lang ?? 'en', {
          space: '',
          community: '',
          organisation: '',
          ecosystem: '',
        })
      : '',
    {
      space: tSpaces('nounSpace'),
      community: tSpaces('nounCommunity'),
      organisation: tSpaces('nounOrganisation'),
      ecosystem: tSpaces('nounEcosystem'),
      other: tSpaces('nounOther'),
    },
  );
  const NounIcon = NOUN_ICONS[noun.kind];
  const tabCount = root.length + (more.length > 0 ? 1 : 0);

  return (
    <nav
      data-wl-bottom-bar
      aria-label={t('overview')}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-page-background xl:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      {secondary.length > 0 ? (
        <div
          className="flex items-center overflow-x-auto border-b border-border bg-background-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ height: SUB_NAV_PX }}
        >
          <div className="mx-auto flex h-full w-max items-center gap-0.5 px-2">
            {secondary.map((item) => (
              <BarLink key={item.key} item={item} sub />
            ))}
          </div>
        </div>
      ) : null}
      <div
        className="mx-auto grid max-w-lg items-end px-1"
        style={{
          height: TAB_BAR_PX,
          gridTemplateColumns: `repeat(${tabCount}, minmax(0, 1fr))`,
        }}
      >
        {root.map((item) => (
          <BarLink key={item.key} item={item} />
        ))}
        {firstMore ? (
          <BarLink
            item={{
              ...firstMore,
              label: nounLabel,
              active: moreActive,
              Icon: NounIcon,
            }}
          />
        ) : null}
      </div>
    </nav>
  );
}

function BarLink({
  item,
  sub = false,
}: {
  item: WhiteLabelMenuItem;
  sub?: boolean;
}) {
  const { href, label, active, Icon } = item;
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex flex-col items-center gap-0.5 text-muted-foreground',
        sub
          ? 'h-full w-[4.25rem] shrink-0 justify-center px-0.5'
          : 'justify-end overflow-visible pb-2',
        active && 'text-foreground',
      )}
    >
      <span
        className={cn(
          'grid shrink-0 place-items-center',
          active && 'border-t border-foreground',
        )}
        style={{ width: sub ? 22 : 28, height: sub ? 22 : 28 }}
      >
        <Icon
          className={sub ? 'block h-4 w-4' : 'block h-5 w-5'}
          strokeWidth={sub ? 1.5 : 1.25}
          aria-hidden
        />
      </span>
      <span
        className={cn(
          'max-w-full truncate px-0.5 leading-tight tracking-tight',
          sub ? 'text-[9px]' : 'text-[10px]',
        )}
      >
        {label}
      </span>
    </Link>
  );
}
