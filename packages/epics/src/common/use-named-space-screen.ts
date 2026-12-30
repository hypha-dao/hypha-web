'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import {
  spaceMenuLabel,
  type SpaceMenuLabelText,
  type SpaceSectionNavKey,
} from './space-section-nav';

/** The name on the left menu for this screen. Page titles use this too. */
export function useSpaceMenuLabel(
  spaceSlug: string | null | undefined,
  key: SpaceSectionNavKey,
): string {
  const locale = useLocale();
  const tCommon = useTranslations('Common');
  const tNavigation = useTranslations('Navigation');
  const tTreasury = useTranslations('TreasuryTab');
  const tCoherence = useTranslations('CoherenceTab');
  const tSelect = useTranslations('SelectNavigationAction');
  const { space } = useSpaceBySlug(spaceSlug ?? '');
  const text: SpaceMenuLabelText = {
    overview: tCommon('overview'),
    agreements: tCommon('Agreements'),
    quests: tCommon('quests'),
    members: tCommon('Members'),
    treasury: tCommon('Treasury'),
    wallet: tNavigation('myWallet'),
    messages: tNavigation('chat'),
    calendar: tCommon('Calendar'),
    signals: tCommon('Signals'),
    pipeline: tCommon('Pipeline'),
    taskBoard: tCommon('taskBoard'),
    energy: tCommon('Energy'),
    rewards: tTreasury('rewardsSection.title'),
    memory: tCoherence('spaceMemory'),
    context: tCommon('context'),
    ecosystem: tSelect('ecosystem'),
  };
  return spaceMenuLabel(
    key,
    text,
    spaceSlug ? space?.screenLayout : null,
    locale,
  );
}
