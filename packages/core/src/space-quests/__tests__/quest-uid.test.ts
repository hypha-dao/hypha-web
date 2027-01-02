import { describe, expect, it, vi } from 'vitest';

vi.mock('uuid', () => ({ v7: () => '01890a5d-ac96-774b-bcce-b302099a8057' }));

import { newQuestUid } from '../quest-uid';

describe('quest uid', () => {
  it('is `quest_` and the encoded UUIDv7', () => {
    expect(newQuestUid()).toBe('quest_01h455vb4pex5vsknk084sn02q');
  });
});
