export {
  firstTwoMarkdownParagraphs,
  formatQuestTargetShort,
  isLocalCalendarDay,
  isUpcomingCallJoinable,
  liquidTreasuryRows,
  liquidTreasuryTotalUsd,
  LIQUID_TREASURY_SYMBOLS,
  missionStatAmount,
  nextNowRefreshDelayMs,
  questMilestoneProgress,
  selectActiveQuests,
  selectTopSignalsLast7Days,
  selectUpcomingCalls,
  stampOf,
  type LiquidTreasuryRow,
  type LiquidTreasurySymbol,
  type QuestSortable,
  type SignalSortable,
  type UpcomingCallRow,
} from '@hypha-platform/core/space/overview-ops';

import type { LiquidTreasurySymbol } from '@hypha-platform/core/space/overview-ops';

export const LIQUID_TREASURY_LOGOS: Record<LiquidTreasurySymbol, string> = {
  USDC: '/placeholder/usdc-icon.svg',
  EURC: '/placeholder/eurc-icon.svg',
  ETH: '/placeholder/eth.svg',
};
