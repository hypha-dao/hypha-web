import { describe, expect, it, vi } from 'vitest';
import {
  participantHasLiveMicrophone,
  newMicrophoneRequests,
  publishMutedMicrophone,
  requestMicrophoneMuted,
} from '../livekit-call-helpers';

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

describe('participantHasLiveMicrophone', () => {
  type Mic = Parameters<typeof participantHasLiveMicrophone>[0];
  it.each([
    ['published and unmuted', { track: {}, isMuted: false }, true],
    ['muted', { track: {}, isMuted: true }, false],
    ['without a track', { track: undefined, isMuted: false }, false],
    ['not published', undefined, false],
  ])('%s', (_name, publication, live) => {
    const participant = {
      getTrackPublication: () => publication,
    } as unknown as Mic;
    expect(participantHasLiveMicrophone(participant)).toBe(live);
  });
});

describe('requestMicrophoneMuted', () => {
  /** As LiveKit: turning off what is not published yet does nothing. */
  function setupMic() {
    const mic: { publication?: { track: object; isMuted: boolean } } = {};
    const prompts: (() => void)[] = [];
    const participant = {
      getTrackPublication: () => mic.publication,
      setMicrophoneEnabled: vi.fn(async (enabled: boolean) => {
        if (mic.publication) mic.publication.isMuted = !enabled;
        else if (enabled) {
          await new Promise<void>((allow) => prompts.push(allow));
          mic.publication = { track: {}, isMuted: false };
        }
      }),
    } as unknown as Parameters<typeof requestMicrophoneMuted>[0];
    const requests = newMicrophoneRequests();
    const request = (muted: boolean, prepare = async () => {}) =>
      requestMicrophoneMuted(participant, muted, requests, prepare);
    const allow = () => prompts.splice(0).forEach((go) => go());
    const tick = () => new Promise((resolve) => setTimeout(resolve));
    const live = () => participantHasLiveMicrophone(participant);
    return { participant, request, allow, tick, live };
  }

  it('turns the microphone on and off', async () => {
    const { request, allow, tick, live } = setupMic();
    const on = request(false);
    await tick();
    allow();
    expect(await on).toBe(true);
    expect(live()).toBe(true);
    expect(await request(true)).toBe(true);
    expect(live()).toBe(false);
  });

  it('ends muted when muted while the microphone was still starting', async () => {
    const { request, allow, tick, live } = setupMic();
    const on = request(false);
    await tick();
    const off = request(true);
    await tick();
    allow();
    expect(await off).toBe(true);
    expect(await on).toBe(false);
    expect(live()).toBe(false);
  });

  it('says a mute failed when the microphone started and would not mute', async () => {
    const { participant, request, allow, tick, live } = setupMic();
    const on = request(false);
    await tick();
    const off = request(true);
    await tick();
    vi.mocked(participant.setMicrophoneEnabled).mockRejectedValueOnce(
      new Error('busy'),
    );
    allow();
    await expect(on).rejects.toThrow('busy');
    expect(live()).toBe(true);
    expect(await off).toBe(false);
  });

  it('ends on when an earlier mute lands after the newest unmute', async () => {
    const { participant, request, allow, tick, live } = setupMic();
    const first = request(false);
    await tick();
    allow();
    await first;
    const setEnabled = vi.mocked(participant.setMicrophoneEnabled);
    const now = setEnabled.getMockImplementation()!;
    let land = () => {};
    setEnabled.mockImplementationOnce(async (enabled) => {
      await new Promise<void>((resolve) => (land = resolve));
      return now(enabled);
    });
    const off = request(true);
    const on = request(false);
    await tick();
    land();
    expect(await on).toBe(true);
    expect(live()).toBe(true);
    expect(await off).toBe(false);
  });

  it('does not start a microphone muted before its turn came', async () => {
    const { participant, request } = setupMic();
    let ready = () => {};
    const on = request(false, () => new Promise<void>((go) => (ready = go)));
    const off = request(true);
    ready();
    expect(await off).toBe(true);
    expect(await on).toBe(false);
    expect(participant.setMicrophoneEnabled).not.toHaveBeenCalledWith(
      true,
      undefined,
    );
  });
});
