import { describe, expect, it } from 'vitest';
import {
  CALL_MOOD_EMOJI,
  isValidReactionKey,
} from '@hypha-platform/core/client';
import {
  CALL_BE_RIGHT_BACK_EMOJI,
  CALL_REACTION_EMOJIS,
} from '../call-zoom-reaction-catalog';

describe('call-zoom-reaction-catalog', () => {
  it('offers the ten emoji of the menu', () => {
    expect(CALL_REACTION_EMOJIS).toEqual([
      '👍',
      '👏',
      '❤️',
      '😂',
      '😮',
      '🎉',
      '🙏',
      '🤔',
      '👋',
      '🚀',
    ]);
  });

  it('everything the menu can send is a valid Matrix reaction key', () => {
    const all = [
      ...CALL_REACTION_EMOJIS,
      ...Object.values(CALL_MOOD_EMOJI),
      CALL_BE_RIGHT_BACK_EMOJI,
    ];
    for (const emoji of all) {
      expect(isValidReactionKey(emoji), emoji).toBe(true);
    }
  });
});
