'use client';

const playbackElements = new Set<HTMLMediaElement>();
/** #2797: the member's speaker for call audio; null = browser default (nothing applied). */
let audioOutputDeviceId: string | null = null;

type SinkCapableElement = HTMLMediaElement & {
  sinkId?: string;
  setSinkId?: (sinkId: string) => Promise<void>;
};

/** Elements with a `setSinkId` in flight: `sinkId` changes only once it succeeds. */
const pendingSinkElements = new WeakSet<HTMLMediaElement>();
/** The speaker that failed on an element (unplugged); reset when the member chooses again. */
let unusableSinkIds = new WeakMap<HTMLMediaElement, string>();
/** Elements where the default output failed too; reset when the member chooses again. */
let defaultSinkFailed = new WeakSet<HTMLMediaElement>();
/** Bumped on every new choice: a failure is recorded only for the choice that is still current. */
let audioOutputChoice = 0;

/**
 * #2797: sends an audio element to the chosen speaker. Only `<audio>`: call audio plays from the
 * remote audio sinks (#2708); the video elements here are muted. One request per element at a
 * time; when it settles the element is checked against the latest choice again, so a choice made
 * meanwhile is never skipped. A speaker that cannot be used falls back to the default output.
 */
function applyCallAudioOutput(element: HTMLMediaElement): void {
  if (element.localName !== 'audio') return;
  const sink = element as SinkCapableElement;
  if (typeof sink.setSinkId !== 'function') return;
  if (pendingSinkElements.has(element)) return;
  const wanted = audioOutputDeviceId ?? '';
  const target = unusableSinkIds.get(element) === wanted ? '' : wanted;
  if ((sink.sinkId ?? '') === target) return;
  // The default output failed on this element: nothing better to try until a new choice.
  if (!target && defaultSinkFailed.has(element)) return;
  pendingSinkElements.add(element);
  const choice = audioOutputChoice;
  sink.setSinkId(target).then(settle, () => {
    if (choice === audioOutputChoice) {
      if (target) unusableSinkIds.set(element, target);
      else defaultSinkFailed.add(element);
    }
    settle();
  });
  /** Always re-checked: a choice made while this request was pending is applied now. */
  function settle() {
    pendingSinkElements.delete(element);
    if (playbackElements.has(element)) applyCallAudioOutput(element);
  }
}

/** #2797: the speaker for all call audio, now and for elements registered later. */
export function setCallPlaybackAudioOutput(deviceId: string | null): void {
  const next = deviceId || null;
  if (next === audioOutputDeviceId) return;
  audioOutputDeviceId = next;
  audioOutputChoice += 1;
  unusableSinkIds = new WeakMap();
  defaultSinkFailed = new WeakSet();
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
  unusableSinkIds = new WeakMap();
  defaultSinkFailed = new WeakSet();
}
