/** Marker for a Matrix room that belongs to one quest task, not the quest. */
export type CoherenceRoomKind = 'quest-task';

export type QuestChannelJoinPlan =
  | { action: 'open-quest' }
  | { action: 'join-passed'; roomId: string }
  | { action: 'abort' };

/**
 * Quest-channel join: #2990 re-resolves the quest room so draft, vote and
 * active share one persistent room. A task discussion (#2978) must keep the
 * room the opener passed; otherwise that override replaces it with the quest's.
 */
export function planQuestChannelJoin(input: {
  roomKind: CoherenceRoomKind | null | undefined;
  passedRoomId: string | null | undefined;
}): QuestChannelJoinPlan {
  if (input.roomKind !== 'quest-task') {
    return { action: 'open-quest' };
  }
  const roomId = input.passedRoomId?.trim() ?? '';
  if (!roomId) return { action: 'abort' };
  return { action: 'join-passed', roomId };
}
