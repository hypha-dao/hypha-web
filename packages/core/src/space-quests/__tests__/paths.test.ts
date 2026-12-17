import { describe, expect, it } from 'vitest';
import {
  SPACE_QUEST_DETAIL_SEGMENT,
  spaceQuestDetailHref,
  spaceQuestDetailPath,
} from '../paths';

describe('spaceQuestDetailPath', () => {
  it('namespaces the slug under quests/quest', () => {
    expect(SPACE_QUEST_DETAIL_SEGMENT).toBe('quest');
    expect(spaceQuestDetailPath('garden')).toBe('quests/quest/garden');
    expect(spaceQuestDetailPath('garden', 'updates')).toBe(
      'quests/quest/garden/updates',
    );
    expect(spaceQuestDetailPath('garden', 'tasks', 'write-brief')).toBe(
      'quests/quest/garden/tasks/write-brief',
    );
  });

  it('encodes the slug, not the extra segments', () => {
    expect(spaceQuestDetailPath('a b/c', 'updates')).toBe(
      'quests/quest/a%20b%2Fc/updates',
    );
  });
});

describe('spaceQuestDetailHref', () => {
  it('builds the DHO path', () => {
    expect(spaceQuestDetailHref('en', 'hypha', 'garden')).toBe(
      '/en/dho/hypha/quests/quest/garden',
    );
    expect(spaceQuestDetailHref('pt', 'hypha', 'garden', 'tasks')).toBe(
      '/pt/dho/hypha/quests/quest/garden/tasks',
    );
  });
});
