import type { SpaceContextSectionKey } from '@hypha-platform/core/client';
import { SPACE_CONTEXT_PATH_SEGMENT } from '@hypha-platform/core/space/screen-layout';

/** Ratification form for the space, optionally preselecting sections. */
export function spaceContextProposeHref(
  locale: string,
  spaceSlug: string,
  sectionKeys: SpaceContextSectionKey[] = [],
): string {
  const href = `/${locale}/dho/${spaceSlug}/${SPACE_CONTEXT_PATH_SEGMENT}/create`;
  if (sectionKeys.length === 0) return href;
  const query = new URLSearchParams({ sections: sectionKeys.join(',') });
  return `${href}?${query.toString()}`;
}
