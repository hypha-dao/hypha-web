'use client';

import {
  displaySpaceContextSectionTitle,
  headingForSectionKey,
  type BuiltinSpaceContextSectionKey,
  type SpaceContextSectionKey,
} from '@hypha-platform/core/client';
import { useTranslations } from 'next-intl';

export const SPACE_CONTEXT_SECTION_MESSAGE_KEYS = {
  mission: 'sections.mission',
  vision: 'sections.vision',
  strategy: 'sections.strategy',
  objectives: 'sections.objectives',
  key_repositories: 'sections.keyRepositories',
  tools: 'sections.tools',
  how_we_decide: 'sections.howWeDecide',
} as const satisfies Record<
  BuiltinSpaceContextSectionKey,
  | 'sections.mission'
  | 'sections.vision'
  | 'sections.strategy'
  | 'sections.objectives'
  | 'sections.keyRepositories'
  | 'sections.tools'
  | 'sections.howWeDecide'
>;

type SpaceContextT = ReturnType<typeof useTranslations<'SpaceContext'>>;

export function localizedSpaceContextSectionTitle(
  section: { sectionKey: SpaceContextSectionKey; title: string },
  t: SpaceContextT,
): string {
  return displaySpaceContextSectionTitle(section, (key) =>
    t(SPACE_CONTEXT_SECTION_MESSAGE_KEYS[key]),
  );
}

export function useSpaceContextSectionTitle(
  section:
    | { sectionKey: SpaceContextSectionKey; title: string }
    | SpaceContextSectionKey,
): string {
  const t = useTranslations('SpaceContext');
  if (typeof section === 'string') {
    return localizedSpaceContextSectionTitle(
      { sectionKey: section, title: headingForSectionKey(section) },
      t,
    );
  }
  return localizedSpaceContextSectionTitle(section, t);
}
