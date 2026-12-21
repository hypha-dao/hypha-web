'use client';

import * as React from 'react';
import { Badge, type BadgeProps } from '@hypha-platform/ui';
import { useHasSpacePaid } from '../hooks';
import { useSpacePayments } from '../hooks/use-space-payments';
import { cleanPath } from '../utils/cleanPath';
import { usePathname } from 'next/navigation';
import { useSpaceMember } from '../hooks';
import { useAuthentication } from '@hypha-platform/authentication';
import Link from 'next/link';
import { useIsDelegate } from '@hypha-platform/core/client';
import { useFormatter, useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';

interface SubscriptionBadgeProps extends Omit<BadgeProps, 'isLoading'> {
  web3SpaceId: number;
  /**
   * When true, use a single high-contrast border + text tuned for dark hero
   * banners (avoids stacking `colorVariant` outline with forced accent borders).
   */
  onHeroBackground?: boolean;
}

const PATH_SELECT_ACTIVATE_ACTION = '/select-activate-action';

export function SubscriptionBadge({
  web3SpaceId,
  className,
  onHeroBackground = false,
  ...props
}: SubscriptionBadgeProps) {
  const tCommon = useTranslations('Common');
  const tSpaces = useTranslations('Spaces');
  const format = useFormatter();
  const pathname = usePathname();
  const { payments, isLoading } = useSpacePayments({
    spaceId: BigInt(web3SpaceId),
  });
  const { hasSpacePaid } = useHasSpacePaid({
    spaceId: BigInt(web3SpaceId),
  });
  const { isMember } = useSpaceMember({ spaceId: web3SpaceId as number });
  const { isDelegate } = useIsDelegate({ spaceId: web3SpaceId as number });
  const { isAuthenticated } = useAuthentication();

  const isDisabled = !isAuthenticated || (!isMember && !isDelegate);
  const tooltipMessage = !isAuthenticated
    ? tCommon('signIn')
    : !isMember && !isDelegate
    ? tCommon('joinSpaceToUse')
    : '';

  let expiryTime: bigint = BigInt(0);
  let freeTrialUsed: boolean = false;

  if (payments) {
    [expiryTime, freeTrialUsed] = payments;
  }

  const daysLeft = expiryTime
    ? Math.ceil(
        (Number(expiryTime) * 1000 - Date.now()) / (1000 * 60 * 60 * 24),
      )
    : 0;

  const formatDate = (timestamp: bigint) => {
    const date = new Date(Number(timestamp) * 1000);
    return format.dateTime(date, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  let status:
    | 'active'
    | 'activeFreeTrial'
    | 'activate'
    | 'expired'
    | 'activeFreeTrialExpiring'
    | null = null;
  let label: string = '';

  if (isLoading || !payments) {
    return null;
  }

  if (!hasSpacePaid && freeTrialUsed && daysLeft > 0) {
    status = daysLeft <= 14 ? 'activeFreeTrialExpiring' : 'activeFreeTrial';
    label = tSpaces('subscriptionBadgeActiveFreeTrialUntil', {
      date: formatDate(expiryTime),
    });
  } else if (hasSpacePaid && daysLeft > 0 && daysLeft <= 14) {
    status = 'activate';
    label = tSpaces('subscriptionBadgeRenewBefore', {
      date: formatDate(expiryTime),
    });
  } else if (hasSpacePaid && daysLeft > 0) {
    status = 'active';
    label = tSpaces('subscriptionBadgeActiveUntil', {
      date: formatDate(expiryTime),
    });
  } else if (daysLeft <= 0 && expiryTime > 0) {
    status = 'expired';
    label = tSpaces('subscriptionBadgeExpiredSince', {
      date: formatDate(expiryTime),
    });
  }

  if (!status) {
    return null;
  }

  const variantMap: Record<
    NonNullable<typeof status>,
    { colorVariant: BadgeProps['colorVariant'] }
  > = {
    active: { colorVariant: 'success' },
    activeFreeTrial: { colorVariant: 'success' },
    /* Renew / trial-expiring: space accent (not warn amber) so CTAs match imagery */
    activeFreeTrialExpiring: { colorVariant: 'accent' },
    activate: { colorVariant: 'accent' },
    expired: { colorVariant: 'error' },
  };

  /** Hero plate (dark imagery): white/light text, transparent fill; renew uses space-accent border */
  const heroBannerClassByStatus: Record<NonNullable<typeof status>, string> = {
    active:
      '!rounded-none !bg-transparent shadow-none !ring-0 hover:!ring-0 !border-white/55 !text-white hover:!border-white/80 hover:!bg-transparent hover:!text-white',
    activeFreeTrial:
      '!rounded-none !bg-transparent shadow-none !ring-0 hover:!ring-0 !border-white/55 !text-white hover:!border-white/80 hover:!bg-transparent hover:!text-white',
    activeFreeTrialExpiring:
      'space-accent-outline !rounded-none !bg-transparent shadow-none !ring-0 hover:!ring-0 !text-white hover:!bg-transparent hover:!text-white',
    activate:
      'space-accent-outline !rounded-none !bg-transparent shadow-none !ring-0 hover:!ring-0 !text-white hover:!bg-transparent hover:!text-white',
    expired:
      '!rounded-none !bg-transparent shadow-none !ring-0 hover:!ring-0 !border-red-400/90 !text-red-50 hover:!border-red-300/90 hover:!bg-transparent hover:!text-red-50',
  };

  /** Sticky chrome / light surfaces: dark text, transparent fill, keep status outline */
  const lightSurfaceClassByStatus: Record<
    NonNullable<typeof status>,
    string
  > = {
    active:
      '!rounded-none !bg-transparent shadow-none !ring-0 hover:!ring-0 !border-success-8/80 !text-foreground hover:!border-success-9 hover:!bg-transparent hover:!text-foreground',
    activeFreeTrial:
      '!rounded-none !bg-transparent shadow-none !ring-0 hover:!ring-0 !border-success-8/80 !text-foreground hover:!border-success-9 hover:!bg-transparent hover:!text-foreground',
    activeFreeTrialExpiring:
      'space-accent-outline !rounded-none !bg-transparent shadow-none !ring-0 hover:!ring-0 !text-foreground hover:!bg-transparent hover:!text-foreground',
    activate:
      'space-accent-outline !rounded-none !bg-transparent shadow-none !ring-0 hover:!ring-0 !text-foreground hover:!bg-transparent hover:!text-foreground',
    expired:
      '!rounded-none !bg-transparent shadow-none !ring-0 hover:!ring-0 !border-error-8/80 !text-foreground hover:!border-error-9 hover:!bg-transparent hover:!text-foreground',
  };

  const { colorVariant } = variantMap[status];

  return (
    <Link
      className={isDisabled ? 'cursor-not-allowed' : ''}
      title={tooltipMessage || ''}
      href={
        isDisabled ? {} : `${cleanPath(pathname)}${PATH_SELECT_ACTIVATE_ACTION}`
      }
    >
      <Badge
        variant="outline"
        size={1}
        colorVariant={colorVariant}
        className={cn(
          onHeroBackground
            ? heroBannerClassByStatus[status]
            : lightSurfaceClassByStatus[status],
          className,
        )}
        {...props}
        data-space-status={onHeroBackground ? undefined : ''}
        data-space-label={onHeroBackground ? '' : undefined}
      >
        {label}
      </Badge>
    </Link>
  );
}
