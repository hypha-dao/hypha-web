'use client';

import { SPACE_CONTEXT_PATH_SEGMENT } from '@hypha-platform/core/space/screen-layout';

const VALID_DHO_TABS = new Set([
  'overview',
  'ecosystem-navigation',
  'coherence',
  'agreements',
  'members',
  'calendar',
  'treasury',
  'banking',
  'rewards',
  'memory',
  'context',
  SPACE_CONTEXT_PATH_SEGMENT,
]);

type GetDhoSpaceContextPathParams = {
  pathname: string | null | undefined;
  lang: string;
  spaceSlug: string;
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
}: GetDhoSpaceContextPathParams) {
  if (pathname == null) {
    return pathname;
  }

  const match = pathname.match(/^\/[^/]+\/dho\/[^/]+(?:\/([^/]+))?/);
  if (!match) {
    return `/${lang}/dho/${spaceSlug}/overview`;
  }

  const nextSegment = match?.[1];
  const activeTab =
    nextSegment === 'context' || nextSegment === SPACE_CONTEXT_PATH_SEGMENT
      ? SPACE_CONTEXT_PATH_SEGMENT
      : nextSegment && VALID_DHO_TABS.has(nextSegment)
      ? nextSegment
      : 'agreements';

  return `/${lang}/dho/${spaceSlug}/${activeTab}`;
}
