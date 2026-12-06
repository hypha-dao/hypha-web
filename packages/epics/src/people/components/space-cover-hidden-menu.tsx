'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Settings, UserPlus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePathname } from 'next/navigation';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import { spaceScreenShowsBanner } from '@hypha-platform/core/space/screen-layout';
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@hypha-platform/ui';

import { spaceSettingsHref } from '../../common/app-navigation-session';
import { ActionGate } from '../../common/action-capabilities';
import {
  SpaceModeLabel,
  SubscriptionBadge,
  useSpaceMember,
} from '../../spaces';
import { SpaceMemberInviteButton } from './space-member-invite-button';

const COVER_HIDDEN_QUERY = '(max-width: 1279px)';

/** The space on this URL when its cover is hidden. Null while that is unknown. */
export function useCoverHiddenSpace() {
  const pathname = usePathname();
  const match = pathname.match(/^\/([^/]+)\/dho\/([^/]+)/);
  const lang = match?.[1];
  const spaceSlug = match?.[2] ? decodeURIComponent(match[2]) : '';
  const { space, isLoading } = useSpaceBySlug(spaceSlug);
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia(COVER_HIDDEN_QUERY);
    const apply = () => setNarrow(mq.matches);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, []);

  if (!lang || !spaceSlug || isLoading || !space) return null;
  if (spaceScreenShowsBanner(space.screenLayout, { mobile: narrow })) {
    return null;
  }

  const flags = space.flags ?? [];
  return {
    lang,
    spaceSlug,
    web3SpaceId:
      typeof space.web3SpaceId === 'number' ? space.web3SpaceId : undefined,
    isSandbox: flags.includes('sandbox'),
    isDemo: flags.includes('demo'),
    isArchived: flags.includes('archived'),
  };
}

/** Invite dialog for the profile menu. Stays mounted after the menu closes. */
export function SpaceCoverHiddenInviteDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const space = useCoverHiddenSpace();
  if (!space) return null;
  return (
    <SpaceMemberInviteButton
      spaceSlug={space.spaceSlug}
      lang={space.lang}
      web3SpaceId={space.web3SpaceId}
      hideTrigger
      open={open}
      onOpenChange={onOpenChange}
    />
  );
}

/**
 * Invite, space settings, and the trial label. Shown in the profile menu
 * only when the space cover is hidden.
 */
export function SpaceCoverHiddenMenu({
  surface,
  itemClassName,
  onInvite,
  onNavigate,
}: {
  surface: 'menu' | 'sheet';
  itemClassName: string;
  onInvite: () => void;
  onNavigate?: () => void;
}) {
  const space = useCoverHiddenSpace();
  const pathname = usePathname();
  const tMembers = useTranslations('MembersTab');
  const tSettings = useTranslations('ModalAside');
  const { isMember } = useSpaceMember({ spaceId: space?.web3SpaceId });
  if (!space) return null;

  const settingsHref = spaceSettingsHref(space.lang, space.spaceSlug, pathname);
  const inviteLabel = tMembers('inviteMember');
  const settingsLabel = tSettings('spaceSettings');

  const invite =
    isMember === true ? (
      <ActionGate
        kind="member-action"
        fullAppPath={`/${space.lang}/dho/${space.spaceSlug}/members`}
        label={inviteLabel}
      >
        {surface === 'menu' ? (
          <DropdownMenuItem className={itemClassName} onSelect={onInvite}>
            <UserPlus className="craft-icon" strokeWidth={1.25} aria-hidden />
            <span className="flex-1">{inviteLabel}</span>
          </DropdownMenuItem>
        ) : (
          <button type="button" className={itemClassName} onClick={onInvite}>
            <UserPlus className="craft-icon" strokeWidth={1.25} aria-hidden />
            <span className="flex-1">{inviteLabel}</span>
          </button>
        )}
      </ActionGate>
    ) : null;

  const settings =
    surface === 'menu' ? (
      <DropdownMenuItem className={itemClassName} asChild>
        <Link href={settingsHref}>
          <Settings className="craft-icon" strokeWidth={1.25} aria-hidden />
          <span className="flex-1">{settingsLabel}</span>
        </Link>
      </DropdownMenuItem>
    ) : (
      <Link href={settingsHref} className={itemClassName} onClick={onNavigate}>
        <Settings className="craft-icon" strokeWidth={1.25} aria-hidden />
        <span className="flex-1">{settingsLabel}</span>
      </Link>
    );

  const status = (
    <div className="flex flex-col items-start gap-2 px-3 py-2 empty:hidden">
      {space.web3SpaceId !== undefined ? (
        <SubscriptionBadge
          web3SpaceId={space.web3SpaceId}
          className="h-auto max-w-full whitespace-normal"
        />
      ) : null}
      <SpaceModeLabel
        web3SpaceId={space.web3SpaceId}
        isSandbox={space.isSandbox}
        isDemo={space.isDemo}
        isArchived={space.isArchived}
        lang={space.lang}
        spaceSlug={space.spaceSlug}
      />
    </div>
  );

  if (surface === 'sheet') {
    return (
      <div className="border-b border-border py-1">
        {invite}
        {settings}
        {status}
      </div>
    );
  }

  return (
    <>
      <DropdownMenuSeparator className="my-0 h-px bg-border" />
      <DropdownMenuGroup>
        {invite}
        {settings}
      </DropdownMenuGroup>
      {status}
    </>
  );
}
