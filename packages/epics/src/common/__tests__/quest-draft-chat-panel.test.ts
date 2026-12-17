import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const panel = readFileSync(
  new URL('../human-right-panel.tsx', import.meta.url),
  'utf8',
);

describe('quest draft chat panel', () => {
  it('does not mount the saved-quest helper on a draft: slug', () => {
    expect(panel).toContain(
      'parseQuestDraftChatSlug(coherenceSlug.trim()) == null',
    );
  });

  it('keeps Quest Helper from covering an open Matrix quest room', () => {
    expect(panel).toContain("coherenceChannel !== 'quest'");
  });

  it('does not wait for Matrix store sync before showing a quest or draft room', () => {
    const draftOpen = panel.slice(
      panel.indexOf('getQuestDraftRoom'),
      panel.indexOf('useEffect(() => {', panel.indexOf('getQuestDraftRoom')),
    );
    const questOpen = panel.slice(
      panel.indexOf('getQuestRoom = useCallback'),
      panel.indexOf('getQuestDraftRoom'),
    );
    expect(draftOpen).not.toContain('hasRoom:');
    expect(questOpen).not.toContain('hasRoom:');
  });

  it('joins a passed quest-task room instead of calling openQuest', () => {
    const questJoin = panel.slice(
      panel.indexOf('const questJoin = planQuestChannelJoin'),
      panel.indexOf('} else if (!targetRoomId)'),
    );
    expect(questJoin).toContain("questJoin.action === 'join-passed'");
    expect(questJoin).toContain('matrixRef.current.joinRoom(questJoin.roomId)');
    const joinPassedAt = questJoin.indexOf(
      "questJoin.action === 'join-passed'",
    );
    const openQuestAt = questJoin.indexOf('const openQuest =');
    expect(joinPassedAt).toBeGreaterThan(-1);
    expect(openQuestAt).toBeGreaterThan(joinPassedAt);
  });

  it('sends on the joined room id, not a later quest re-resolve', () => {
    expect(panel).toContain('const sendRoomId = roomId');
    expect(panel).toContain('await matrixRef.current.sendMessage({');
    expect(panel).toContain('roomId,');
  });
});
