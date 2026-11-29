// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getCallPlaybackAudioOutput,
  registerCallPlaybackElement,
  resetCallPlaybackRegistryForTests,
  setCallPlaybackAudioOutput,
} from '../call-playback-registry';

/** jsdom has no `setSinkId`: an element that records it like Chromium does. */
function sinkElement(
  tag: 'audio' | 'video' = 'audio',
  { fail = new Set<string>() }: { fail?: Set<string> } = {},
) {
  const setSinkId = vi.fn(async (id: string): Promise<void> => {
    if (fail.has(id)) throw new DOMException('gone', 'NotFoundError');
    el.sinkId = id;
  });
  const el = document.createElement(tag) as HTMLMediaElement & {
    sinkId: string;
    setSinkId: typeof setSinkId;
  };
  el.sinkId = '';
  el.setSinkId = setSinkId;
  return el;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('call playback audio output (#2797)', () => {
  beforeEach(() => {
    resetCallPlaybackRegistryForTests();
  });

  it('changes nothing while no speaker is chosen (browser default as before)', () => {
    const audio = sinkElement();
    registerCallPlaybackElement(audio);
    setCallPlaybackAudioOutput(null);
    expect(audio.setSinkId).not.toHaveBeenCalled();
    expect(getCallPlaybackAudioOutput()).toBeNull();
  });

  it('moves registered audio elements and ones registered later to the chosen speaker', async () => {
    const before = sinkElement();
    registerCallPlaybackElement(before);
    setCallPlaybackAudioOutput('usb-speaker');
    const after = sinkElement();
    registerCallPlaybackElement(after);
    await flush();
    expect(before.sinkId).toBe('usb-speaker');
    expect(after.sinkId).toBe('usb-speaker');
    expect(getCallPlaybackAudioOutput()).toBe('usb-speaker');
  });

  it('back to the default output when the choice is cleared', async () => {
    const audio = sinkElement();
    registerCallPlaybackElement(audio);
    setCallPlaybackAudioOutput('usb-speaker');
    await flush();
    setCallPlaybackAudioOutput(null);
    await flush();
    expect(audio.sinkId).toBe('');
  });

  it('leaves video elements alone (muted; call audio plays from the sinks)', () => {
    const video = sinkElement('video');
    registerCallPlaybackElement(video);
    setCallPlaybackAudioOutput('usb-speaker');
    expect(video.setSinkId).not.toHaveBeenCalled();
  });

  it('falls back to the default output when the speaker cannot be used', async () => {
    const audio = sinkElement('audio', { fail: new Set(['gone']) });
    registerCallPlaybackElement(audio);
    setCallPlaybackAudioOutput('usb-speaker');
    await flush();
    expect(audio.sinkId).toBe('usb-speaker');
    setCallPlaybackAudioOutput('gone');
    await flush();
    await flush();
    expect(audio.setSinkId).toHaveBeenLastCalledWith('');
    expect(audio.sinkId).toBe('');
  });

  it('does not skip a choice made while an earlier switch is still pending', async () => {
    const audio = sinkElement();
    let finishUsb: () => void = () => undefined;
    audio.setSinkId.mockImplementationOnce(
      (id: string) =>
        new Promise<void>((resolve) => {
          finishUsb = () => {
            audio.sinkId = id;
            resolve();
          };
        }),
    );
    registerCallPlaybackElement(audio);
    setCallPlaybackAudioOutput('usb-speaker');
    // Back to the default before the USB switch settles: sinkId is still ''.
    setCallPlaybackAudioOutput(null);
    finishUsb();
    await flush();
    expect(audio.sinkId).toBe('');
  });

  it('tries a speaker that failed again when the member chooses it again', async () => {
    const fail = new Set(['usb-speaker']);
    const audio = sinkElement('audio', { fail });
    registerCallPlaybackElement(audio);
    setCallPlaybackAudioOutput('usb-speaker');
    await flush();
    expect(audio.sinkId).toBe('');
    fail.clear();
    setCallPlaybackAudioOutput(null);
    setCallPlaybackAudioOutput('usb-speaker');
    await flush();
    expect(audio.sinkId).toBe('usb-speaker');
  });

  it('applies a newer choice after a pending switch to the default fails', async () => {
    const audio = sinkElement('audio', { fail: new Set(['']) });
    registerCallPlaybackElement(audio);
    setCallPlaybackAudioOutput('speaker-a');
    await flush();
    expect(audio.sinkId).toBe('speaker-a');
    setCallPlaybackAudioOutput(null); // setSinkId('') pending, will fail
    setCallPlaybackAudioOutput('speaker-b');
    await flush();
    await flush();
    expect(audio.sinkId).toBe('speaker-b');
  });

  it('does not retry a failing default output forever', async () => {
    const audio = sinkElement('audio', { fail: new Set(['']) });
    registerCallPlaybackElement(audio);
    setCallPlaybackAudioOutput('speaker-a');
    await flush();
    setCallPlaybackAudioOutput(null);
    await flush();
    await flush();
    expect(audio.setSinkId).toHaveBeenCalledTimes(2);
    expect(audio.sinkId).toBe('speaker-a');
  });

  it('does not let a superseded default failure block the fallback for a newer choice', async () => {
    const fail = new Set(['']);
    const audio = sinkElement('audio', { fail });
    registerCallPlaybackElement(audio);
    setCallPlaybackAudioOutput('speaker-a');
    await flush();
    setCallPlaybackAudioOutput(null); // setSinkId('') pending; it fails for that choice only
    fail.clear();
    fail.add('speaker-b');
    setCallPlaybackAudioOutput('speaker-b'); // fails too: falls back to the default
    await flush();
    await flush();
    await flush();
    expect(audio.setSinkId).toHaveBeenLastCalledWith('');
    expect(audio.sinkId).toBe('');
  });

  it('stops applying to released elements', () => {
    const audio = sinkElement();
    const release = registerCallPlaybackElement(audio);
    release();
    setCallPlaybackAudioOutput('usb-speaker');
    expect(audio.setSinkId).not.toHaveBeenCalled();
  });
});
