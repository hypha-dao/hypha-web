import { v7 as uuidv7 } from 'uuid';
import { encodeTypeIdSuffix } from '../coherence/signal-id';

export const QUEST_UID_PREFIX = 'quest';

/**
 * A new permanent quest id: `quest_` and a UUIDv7 in the TypeID suffix encoding, as for signals.
 * A draft and the first quest made from it share it (#3167). Never changed and never parsed.
 */
export function newQuestUid(): string {
  return `${QUEST_UID_PREFIX}_${encodeTypeIdSuffix(uuidv7())}`;
}
