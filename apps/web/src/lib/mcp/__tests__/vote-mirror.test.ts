import { describe, expect, it, vi } from 'vitest';
import { voteMirrorFor } from '../vote-mirror';

describe('voteMirrorFor: the per-channel switch for the on-chain vote record', () => {
  it('sends the event when the channel has it on', () => {
    const send = vi.fn();
    voteMirrorFor({ publishVotesOnChain: true }, send)({ kind: 'upvote' });
    expect(send).toHaveBeenCalledWith({ kind: 'upvote' });
  });

  it('sends nothing when the channel opted out, removals included', () => {
    const send = vi.fn();
    const mirror = voteMirrorFor({ publishVotesOnChain: false }, send);
    mirror({ kind: 'upvote' });
    mirror({ kind: 'removal' });
    expect(send).not.toHaveBeenCalled();
  });
});
