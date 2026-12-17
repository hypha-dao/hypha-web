import { describe, expect, it } from 'vitest';
import { SPACE_QUEST_DETAIL_SEGMENT } from '@hypha-platform/core/client';
import {
  QUEST_LEGACY_REDIRECT_EXCLUDED_SLUGS,
  questLegacyRedirects,
} from '../space-quest-legacy-redirect';

describe('questLegacyRedirects', () => {
  const rules = questLegacyRedirects(['en', 'pt']);

  it('keeps the namespace in step with core', () => {
    expect(QUEST_LEGACY_REDIRECT_EXCLUDED_SLUGS).toContain(
      SPACE_QUEST_DETAIL_SEGMENT,
    );
  });

  it('rewrites old quest details onto /quests/quest/<slug>', () => {
    expect(rules.length).toBe(6);
    for (const rule of rules) {
      expect(rule.permanent).toBe(true);
      expect(rule.destination).toContain('/quests/quest/:slug');
      expect(rule.source).toContain('(?!');
      expect(rule.source).toContain('select-settings-action');
      expect(rule.source).toContain('new');
    }
  });

  it('covers the main app, mapped hosts, and embed frames', () => {
    const sources = rules.map((rule) => rule.source);
    expect(sources.some((source) => source.includes('/dho/:id/quests/'))).toBe(
      true,
    );
    expect(
      sources.some(
        (source) => source.includes('/quests/') && !source.includes('/dho/'),
      ),
    ).toBe(true);
    expect(sources.some((source) => source.includes('/embed/'))).toBe(true);
  });
});
