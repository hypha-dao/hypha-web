import { describe, expect, it, vi } from 'vitest';
import { publishMutedMicrophone } from '../livekit-call-helpers';

type MicRoom = Parameters<typeof publishMutedMicrophone>[0];

function setup() {
  const order: string[] = [];
  const track = {
    mute: vi.fn(async () => void order.push('mute')),
    stop: vi.fn(),
  };
  const publishTrack = vi.fn(async () => void order.push('publish'));
  const room = {
    localParticipant: {
      createTracks: vi.fn(async () => [track]),
      publishTrack,
    },
  } as unknown as MicRoom;
  return { order, track, publishTrack, room };
}

describe('publishMutedMicrophone', () => {
  it('mutes before publishing', async () => {
    const { order, track, room } = setup();
    await publishMutedMicrophone(room, {});
    expect(order).toEqual(['mute', 'publish']);
    expect(track.stop).not.toHaveBeenCalled();
  });

  it('stops the capture when publishing fails', async () => {
    const { track, publishTrack, room } = setup();
    publishTrack.mockRejectedValueOnce(new Error('refused'));
    await expect(publishMutedMicrophone(room, {})).rejects.toThrow('refused');
    expect(track.stop).toHaveBeenCalledTimes(1);
  });
});
