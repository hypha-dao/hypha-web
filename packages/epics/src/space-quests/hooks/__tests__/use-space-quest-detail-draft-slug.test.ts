import { describe, expect, it } from 'vitest';
import { spaceQuestDetailSlug } from '../use-space-quests';

describe('spaceQuestDetailSlug', () => {
  it('does not treat a draft chat slug as a quest to poll', () => {
    expect(spaceQuestDetailSlug('draft:42')).toBeNull();
    expect(spaceQuestDetailSlug('draft:1')).toBeNull();
  });

  it('keeps a real quest slug', () => {
    expect(spaceQuestDetailSlug('garden')).toBe('garden');
    expect(spaceQuestDetailSlug('onboarding')).toBe('onboarding');
  });
});
