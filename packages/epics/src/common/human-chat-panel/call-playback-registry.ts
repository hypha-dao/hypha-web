'use client';

const playbackElements = new Set<HTMLMediaElement>();
/** #2797: the member's speaker for call audio; null = browser default (nothing applied). */
let audioOutputDeviceId: string | null = null;

type SinkCapableElement = HTMLMediaElement & {
  sinkId?: string;
  setSinkId?: (sinkId: string) => Promise<void>;
};

/**
 * #2797: sends an audio element to the chosen speaker. Only `<audio>`: call audio plays from the
 * remote audio sinks (#2708); the video elements here are muted. A speaker that cannot be used
 * (unplugged) falls back to the default output.
 */
function applyCallAudioOutput(element: HTMLMediaElement): void {
  if (element.localName !== 'audio') return;
  const sink = element as SinkCapableElement;
  if (typeof sink.setSinkId !== 'function') return;
  const target = audioOutputDeviceId ?? '';
  if ((sink.sinkId ?? '') === target) return;
  sink.setSinkId(target).catch(() => {
    // Only when no newer choice arrived meanwhile.
    if (target && audioOutputDeviceId === target) {
      void sink.setSinkId?.('').catch(() => undefined);
    }
  });
}

/** #2797: the speaker for all call audio, now and for elements registered later. */
export function setCallPlaybackAudioOutput(deviceId: string | null): void {
  const next = deviceId || null;
  if (next === audioOutputDeviceId) return;
  audioOutputDeviceId = next;
  playbackElements.forEach(applyCallAudioOutput);
}

/** #2797: the speaker for call sounds played through Web Audio (join chime). */
export function getCallPlaybackAudioOutput(): string | null {
  return audioOutputDeviceId;
}

/**
 * Chrome/Edge show a native `<video>` PiP affordance that opens an OS-level
 * floating window — outside Hypha's dock frame. Calls use Document PiP instead;
 * block native video PiP on every registered call feed surface.
 */
export function hardenCallVideoAgainstNativePictureInPicture(
  element: HTMLMediaElement,
): () => void {
  if (!(element instanceof HTMLVideoElement)) {
    return () => undefined;
  }

  element.disablePictureInPicture = true;
  element.setAttribute('disablePictureInPicture', '');
  element.setAttribute('controlsList', 'nodownload noremoteplayback');

  const onEnterNativePip = () => {
    void document.exitPictureInPicture?.().catch(() => undefined);
  };
  element.addEventListener('enterpictureinpicture', onEnterNativePip);

  return () => {
    element.removeEventListener('enterpictureinpicture', onEnterNativePip);
  };
}

export function registerCallPlaybackElement(
  element: HTMLMediaElement | null,
): () => void {
  if (!element) return () => undefined;
  playbackElements.add(element);
  applyCallAudioOutput(element);
  const releaseNativePipGuard =
    hardenCallVideoAgainstNativePictureInPicture(element);
  return () => {
    releaseNativePipGuard();
    playbackElements.delete(element);
  };
}

export async function resumeCallPlayback(): Promise<void> {
  await Promise.all(
    [...playbackElements].map(async (element) => {
      if (!element.srcObject && !element.src) return;
      try {
        await element.play();
      } catch {
        // Browser autoplay policy — keepalive may retry on visibility.
      }
    }),
  );
}

/** Test-only reset for module state between vitest cases. */
export function resetCallPlaybackRegistryForTests(): void {
  playbackElements.clear();
  audioOutputDeviceId = null;
}
