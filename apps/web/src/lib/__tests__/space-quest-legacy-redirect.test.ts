import { describe, expect, it } from 'vitest';
import { SPACE_QUEST_DETAIL_SEGMENT } from '@hypha-platform/core/client';
// The matcher Next.js itself uses for `source` (its compiled copy ships no types).
// @ts-expect-error TS7016
import { compile, match } from 'next/dist/compiled/path-to-regexp';
import {
  QUEST_LEGACY_REDIRECT_EXCLUDED_SLUGS,
  questLegacyRedirects,
  type QuestLegacyRedirect,
} from '../space-quest-legacy-redirect';

const LOCALES = ['en', 'pt'] as const;
const RULES = questLegacyRedirects(LOCALES);

/** Where Next.js would send `pathname` under the first matching rule, or null. */
function redirectTarget(
  pathname: string,
  rules: QuestLegacyRedirect[] = RULES,
): string | null {
  for (const rule of rules) {
    const matched = match(rule.source, { decode: decodeURIComponent })(
      pathname,
    );
    if (!matched) continue;
    return compile(rule.destination)(matched.params);
  }
  return null;
}

describe('questLegacyRedirects', () => {
  it('keeps the namespace in step with core', () => {
    expect(QUEST_LEGACY_REDIRECT_EXCLUDED_SLUGS).toContain(
      SPACE_QUEST_DETAIL_SEGMENT,
    );
  });

  it('covers the main app, mapped hosts, and embed frames', () => {
    const sources = RULES.map((rule) => rule.source);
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

  it('excludes complete segments, not slug prefixes', () => {
    expect(redirectTarget('/en/dho/space/quests/new-community')).toBe(
      '/en/dho/space/quests/quest/new-community',
    );
    expect(redirectTarget('/en/dho/space/quests/quest-launch')).toBe(
      '/en/dho/space/quests/quest/quest-launch',
    );
    expect(redirectTarget('/en/quests/new-community')).toBe(
      '/en/quests/quest/new-community',
    );
    expect(redirectTarget('/en/quests/quest-launch')).toBe(
      '/en/quests/quest/quest-launch',
    );
    expect(redirectTarget('/embed/s1/en/quests/new-community')).toBe(
      '/embed/s1/en/quests/quest/new-community',
    );
    expect(redirectTarget('/embed/s1/en/quests/quest-launch')).toBe(
      '/embed/s1/en/quests/quest/quest-launch',
    );

    expect(redirectTarget('/en/dho/space/quests/new')).toBeNull();
    expect(
      redirectTarget('/en/dho/space/quests/select-settings-action'),
    ).toBeNull();
    expect(
      redirectTarget('/en/dho/space/quests/select-create-action'),
    ).toBeNull();
    expect(redirectTarget('/en/dho/space/quests/chat')).toBeNull();
    expect(redirectTarget('/en/quests/new')).toBeNull();
    expect(redirectTarget('/embed/s1/en/quests/new')).toBeNull();
    expect(
      redirectTarget('/embed/s1/en/quests/select-settings-action'),
    ).toBeNull();
  });

  it('preserves a legacy exact /quests/quest link without touching canonical details', () => {
    expect(redirectTarget('/en/dho/space/quests/quest')).toBe(
      '/en/dho/space/quests/quest/quest',
    );
    expect(redirectTarget('/en/quests/quest')).toBe('/en/quests/quest/quest');
    expect(redirectTarget('/embed/s1/en/quests/quest')).toBe(
      '/embed/s1/en/quests/quest/quest',
    );
    expect(redirectTarget('/quests/quest')).toBe('/quests/quest/quest');
    expect(redirectTarget('/embed/s1/quests/quest')).toBe(
      '/embed/s1/quests/quest/quest',
    );

    expect(redirectTarget('/en/dho/space/quests/quest/my-quest')).toBeNull();
    expect(redirectTarget('/en/quests/quest/my-quest')).toBeNull();
    expect(redirectTarget('/embed/s1/en/quests/quest/my-quest')).toBeNull();
    expect(redirectTarget('/quests/quest/my-quest')).toBeNull();
    expect(redirectTarget('/embed/s1/quests/quest/my-quest')).toBeNull();
  });

  it('redirects locale-less white-label and embed legacy quest URLs', () => {
    expect(redirectTarget('/quests/community')).toBe('/quests/quest/community');
    expect(redirectTarget('/quests/community/updates')).toBe(
      '/quests/quest/community/updates',
    );
    expect(redirectTarget('/quests/community/tasks/write-brief')).toBe(
      '/quests/quest/community/tasks/write-brief',
    );
    expect(redirectTarget('/quests/new-community')).toBe(
      '/quests/quest/new-community',
    );
    expect(redirectTarget('/quests/quest-launch')).toBe(
      '/quests/quest/quest-launch',
    );
    expect(redirectTarget('/embed/s1/quests/community')).toBe(
      '/embed/s1/quests/quest/community',
    );
    expect(redirectTarget('/embed/s1/quests/community/updates')).toBe(
      '/embed/s1/quests/quest/community/updates',
    );
    expect(redirectTarget('/embed/s1/quests/community/tasks/write-brief')).toBe(
      '/embed/s1/quests/quest/community/tasks/write-brief',
    );

    expect(redirectTarget('/quests/new')).toBeNull();
    expect(redirectTarget('/quests/select-settings-action')).toBeNull();
    expect(redirectTarget('/embed/s1/quests/new')).toBeNull();
    expect(
      redirectTarget('/embed/s1/quests/select-settings-action'),
    ).toBeNull();
  });

  it('keeps locale-less host and embed rules off main-app paths', () => {
    expect(redirectTarget('/en/dho/space/quests/community')).toBe(
      '/en/dho/space/quests/quest/community',
    );
    expect(redirectTarget('/en/dho/space/quests/community/updates')).toBe(
      '/en/dho/space/quests/quest/community/updates',
    );

    const localeLess = RULES.filter(
      (rule) =>
        !rule.source.includes(':lang') && !rule.source.includes('/dho/'),
    );
    expect(localeLess.length).toBeGreaterThan(0);
    expect(
      redirectTarget('/en/dho/space/quests/community', localeLess),
    ).toBeNull();
    expect(redirectTarget('/en/dho/space/overview', localeLess)).toBeNull();
    expect(redirectTarget('/en/network', localeLess)).toBeNull();
  });
});
