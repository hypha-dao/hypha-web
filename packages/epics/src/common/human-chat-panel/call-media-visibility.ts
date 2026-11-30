/**
 * #2735: what a call `<video>` / `<audio>` needs when the tab becomes visible again.
 *
 * Browsers may pause media in a background tab (Safari/iOS in particular), so the
 * call re-checks its media on return. Re-assigning `srcObject` to a stream that is
 * already playing restarts the element's load (the tile shows the avatar, the audio
 * drops for a moment), so only do the least that is needed:
 * - `none`: still playing the right source; leave it alone.
 * - `play`: right source but paused; resume it.
 * - `rebind`: no source, or not the current one; attach again.
 */
export type CallMediaVisibleAction = 'none' | 'play' | 'rebind';

export function resolveCallMediaOnVisible({
  hasSource,
  sourceIsCurrent,
  paused,
}: {
  hasSource: boolean;
  sourceIsCurrent: boolean;
  paused: boolean;
}): CallMediaVisibleAction {
  if (!hasSource || !sourceIsCurrent) return 'rebind';
  if (paused) return 'play';
  return 'none';
}

/** The element already shows this video track (plain stream or a LiveKit `attach`). */
export function callMediaElementHasVideoTrack(
  element: Pick<HTMLMediaElement, 'srcObject'>,
  trackId: string | undefined,
): boolean {
  const source = element.srcObject;
  if (!trackId || !source || typeof MediaStream === 'undefined') return false;
  if (!(source instanceof MediaStream)) return false;
  return source.getVideoTracks().some((track) => track.id === trackId);
}
