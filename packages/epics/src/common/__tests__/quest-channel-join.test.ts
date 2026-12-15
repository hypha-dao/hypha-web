import { describe, expect, it } from 'vitest';
import { planQuestChannelJoin } from '../quest-channel-join';

describe('planQuestChannelJoin', () => {
  it('re-resolves the quest room when no task marker is set', () => {
    expect(
      planQuestChannelJoin({
        roomKind: null,
        passedRoomId: '!quest-room:matrix',
      }),
    ).toEqual({ action: 'open-quest' });
    expect(
      planQuestChannelJoin({
        roomKind: undefined,
        passedRoomId: null,
      }),
    ).toEqual({ action: 'open-quest' });
  });

  it('joins the passed task room so later sends stay there', () => {
    expect(
      planQuestChannelJoin({
        roomKind: 'quest-task',
        passedRoomId: '!task-room:matrix',
      }),
    ).toEqual({ action: 'join-passed', roomId: '!task-room:matrix' });
  });

  it('does not fall back to the quest room when a task has no id yet', () => {
    expect(
      planQuestChannelJoin({
        roomKind: 'quest-task',
        passedRoomId: '  ',
      }),
    ).toEqual({ action: 'abort' });
  });
});
