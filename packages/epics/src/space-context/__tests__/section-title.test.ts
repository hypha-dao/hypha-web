import { describe, expect, it } from 'vitest';
import { localizedSpaceContextSectionTitle } from '../section-title';
import type { SpaceContextSectionKey } from '@hypha-platform/core/client';

const t = ((key: string) =>
  ({
    'sections.mission': 'Missie',
    'sections.vision': 'Visie',
    'sections.strategy': 'Strategie',
    'sections.objectives': 'Korte-termijndoelen',
    'sections.keyRepositories': 'Belangrijke repositories',
    'sections.tools': 'Hulpmiddelen die we gebruiken',
    'sections.howWeDecide': 'Hoe we beslissen waar we aan werken',
  }[key] ?? key)) as ReturnType<
  typeof import('next-intl').useTranslations<'SpaceContext'>
>;

describe('localizedSpaceContextSectionTitle', () => {
  it('translates { sectionKey: mission, title: Mission } in nl to Missie', () => {
    expect(
      localizedSpaceContextSectionTitle(
        { sectionKey: 'mission', title: 'Mission' },
        t,
      ),
    ).toBe('Missie');
  });

  it('translates default Compass section headings', () => {
    expect(
      localizedSpaceContextSectionTitle(
        { sectionKey: 'mission', title: 'Mission' },
        t,
      ),
    ).toBe('Missie');
    expect(
      localizedSpaceContextSectionTitle(
        { sectionKey: 'key_repositories', title: 'Key repositories' },
        t,
      ),
    ).toBe('Belangrijke repositories');
  });

  it('keeps a custom or member-added title', () => {
    expect(
      localizedSpaceContextSectionTitle(
        { sectionKey: 'mission', title: 'Restore the commons' },
        t,
      ),
    ).toBe('Restore the commons');
    expect(
      localizedSpaceContextSectionTitle(
        {
          sectionKey: 'custom-onboard1' as SpaceContextSectionKey,
          title: 'Onboarding',
        },
        t,
      ),
    ).toBe('Onboarding');
  });
});
