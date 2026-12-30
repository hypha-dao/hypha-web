'use client';

import type { SpaceScreenLayoutInput } from '@hypha-platform/core/space/screen-layout';
import { SPACE_CONTEXT_PATH_SEGMENT } from '@hypha-platform/core/space/screen-layout';
import {
  buildSpaceSectionNavItems,
  type SpaceSectionNavKey,
} from './space-section-nav';

/**
 * Path segment to the screen it belongs to.
 * Banking stays under Treasury. Rewards stay under Overview.
 */
const SEGMENT_SCREEN: Record<string, SpaceSectionNavKey> = {
  overview: 'overview',
  energy: 'energy',
  context: 'context',
  'north-star': 'context',
  purpose: 'context',
  [SPACE_CONTEXT_PATH_SEGMENT]: 'context',
  'ecosystem-navigation': 'ecosystem-navigation',
  coherence: 'coherence',
  calendar: 'calendar',
  quests: 'quests',
  pipeline: 'pipeline',
  'task-board': 'task-board',
  agreements: 'agreements',
  treasury: 'treasury',
  banking: 'treasury',
  wallet: 'wallet',
  members: 'members',
  messages: 'messages',
  memory: 'memory',
  rewards: 'overview',
};

/** Screens whose own URL is kept when that screen is visible. */
const KEEP_SEGMENT = new Set(['banking', 'rewards', 'ecosystem-navigation']);

export type SpaceSwitchDestination = {
  screenLayout?: SpaceScreenLayoutInput | null;
  pipelineEnabled?: boolean | null;
  taskBoardEnabled?: boolean | null;
  energyEnabled?: boolean | null;
};

type GetDhoSpaceContextPathParams = {
  pathname: string | null | undefined;
  lang: string;
  spaceSlug: string;
  /** Destination space. Used to skip a screen it does not show. */
  space?: SpaceSwitchDestination | null;
};

export function getDhoSpaceContextPath(
  params: Omit<GetDhoSpaceContextPathParams, 'pathname'> & { pathname: string },
): string;
export function getDhoSpaceContextPath(
  params: Omit<GetDhoSpaceContextPathParams, 'pathname'> & {
    pathname: null | undefined;
  },
): null | undefined;
export function getDhoSpaceContextPath({
  pathname,
  lang,
  spaceSlug,
  space,
}: GetDhoSpaceContextPathParams) {
  if (pathname == null) {
    return pathname;
  }

  const match = pathname.match(/^\/[^/]+\/dho\/[^/]+(?:\/([^/]+))?/);
  if (!match) {
    return firstVisibleScreen(lang, spaceSlug, space);
  }

  const segment = match[1];
  const screen = segment ? SEGMENT_SCREEN[segment] : undefined;
  if (!screen) {
    return `/${lang}/dho/${spaceSlug}/agreements`;
  }

  const stayed = stayPath(lang, spaceSlug, segment, screen);
  if (!knowsScreens(space)) return stayed;

  const items = buildSpaceSectionNavItems({
    lang,
    spaceSlug,
    pathname: stayed,
    pipelineEnabled: Boolean(space.pipelineEnabled),
    taskBoardEnabled: Boolean(space.taskBoardEnabled),
    energyEnabled: space.energyEnabled === true,
    coherenceEnabled: true,
    memoryEnabled: true,
    screenLayout: space.screenLayout,
  });
  if (items.some((item) => item.key === screen)) {
    if (screen === 'overview' && (!segment || segment === 'overview')) {
      return items.find((item) => item.key === 'overview')?.href ?? stayed;
    }
    return stayed;
  }
  return items[0]?.href ?? firstVisibleScreen(lang, spaceSlug, space);
}

function firstVisibleScreen(
  lang: string,
  spaceSlug: string,
  space: SpaceSwitchDestination | null | undefined,
): string {
  const overview = `/${lang}/dho/${spaceSlug}/overview`;
  if (!knowsScreens(space)) return overview;
  const items = buildSpaceSectionNavItems({
    lang,
    spaceSlug,
    pathname: overview,
    pipelineEnabled: Boolean(space.pipelineEnabled),
    taskBoardEnabled: Boolean(space.taskBoardEnabled),
    energyEnabled: space.energyEnabled === true,
    coherenceEnabled: true,
    memoryEnabled: true,
    screenLayout: space.screenLayout,
  });
  return items[0]?.href ?? overview;
}

function stayPath(
  lang: string,
  spaceSlug: string,
  segment: string | undefined,
  screen: SpaceSectionNavKey,
): string {
  const kept =
    segment && KEEP_SEGMENT.has(segment)
      ? segment
      : screen === 'context'
      ? SPACE_CONTEXT_PATH_SEGMENT
      : screen;
  return `/${lang}/dho/${spaceSlug}/${kept}`;
}

function knowsScreens(
  space: SpaceSwitchDestination | null | undefined,
): space is SpaceSwitchDestination {
  if (!space) return false;
  return (
    space.screenLayout !== undefined ||
    space.pipelineEnabled !== undefined ||
    space.taskBoardEnabled !== undefined ||
    space.energyEnabled !== undefined
  );
}
