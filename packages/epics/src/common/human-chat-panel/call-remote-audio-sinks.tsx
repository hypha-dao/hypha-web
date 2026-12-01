'use client';

import { useEffect, useLayoutEffect, useMemo, useReducer, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { CallFeed } from 'matrix-js-sdk/lib/webrtc/callFeed';
import { CallFeedEvent } from 'matrix-js-sdk/lib/webrtc/callFeed';
import {
  callAudioStreamSignature,
  resolveCallAudioPortalTarget,
  retainRemoteCallAudioSinkEntries,
  type RemoteCallAudioSinkEntry,
  type RetainedCallAudioSinkEntry,
} from './call-feed-tile-audio';
import { TILE_SLOT_GRACE_MS } from './call-tile-slots';
import { registerCallPlaybackElement } from './call-playback-registry';
import { resolveCallMediaOnVisible } from './call-media-visibility';

/** `feed` null: the participant left within the grace; the `<audio>` stays, without a source. */
function CallRemoteAudioSink({ feed }: { feed: CallFeed | null }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [, rebind] = useReducer((n: number) => n + 1, 0);
  const stream = feed?.stream ?? null;
  const signature = callAudioStreamSignature(stream);
  const streamRef = useRef(stream);
  /** Written after commit so an uncommitted render never feeds the listener. */
  useLayoutEffect(() => {
    streamRef.current = stream;
  }, [stream]);

  useEffect(() => {
    if (!feed) return;
    feed.on(CallFeedEvent.NewStream, rebind);
    return () => {
      feed.off(CallFeedEvent.NewStream, rebind);
    };
  }, [feed]);

  useEffect(() => {
    const el = audioRef.current;
    const current = streamRef.current;
    if (!el || !current || signature === '') return;
    el.srcObject = current;
    el.play().catch((err) => {
      if (process.env.NODE_ENV === 'development') {
        console.debug('[CallRemoteAudioSink] audio play rejected', err);
      }
    });
    const releasePlayback = registerCallPlaybackElement(el);
    /** #2735: re-assigning the same stream restarts playback (an audio gap); only fix what is off. */
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      /**
       * Compare the audio tracks, not the stream object: a camera unpublish hands a new
       * `MediaStream` around the same mic track, and re-assigning it restarts the audio.
       */
      const action = resolveCallMediaOnVisible({
        hasSource: el.srcObject != null,
        sourceIsCurrent:
          callAudioStreamSignature(el.srcObject as MediaStream | null) ===
          callAudioStreamSignature(streamRef.current),
        paused: el.paused,
      });
      if (action === 'none') return;
      if (action === 'rebind') el.srcObject = streamRef.current;
      void el.play().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      releasePlayback();
      el.srcObject = null;
    };
  }, [signature]);

  /**
   * Always in the main document body, never inside the dock: the sink must not move or remount
   * when the dock moves to the PiP, changes layout or unmounts its stage.
   */
  const audioSink = (
    <audio
      ref={audioRef}
      autoPlay
      playsInline
      aria-hidden
      className="pointer-events-none fixed size-0 overflow-hidden opacity-0"
    />
  );
  if (typeof document === 'undefined') return null;
  return createPortal(audioSink, resolveCallAudioPortalTarget(document));
}

/**
 * Flat list of remote audio sinks, one per remote feed, keyed by `identity:purpose`.
 * Rendered above the stage (so it outlives every stage state) and portaled to the main
 * document body: layout, active-speaker, share and PiP changes never unmount or re-parent an
 * `<audio>` element (#2708).
 */
export function CallRemoteAudioSinks({
  entries,
}: {
  entries: RetainedCallAudioSinkEntry<CallFeed>[];
}) {
  return (
    <>
      {entries.map((entry) => (
        <CallRemoteAudioSink key={entry.key} feed={entry.feed} />
      ))}
    </>
  );
}

const NO_RETAINED: RetainedCallAudioSinkEntry<CallFeed>[] = [];

/**
 * The sink entries plus, for `TILE_SLOT_GRACE_MS`, the sinks of participants who left (source
 * cleared), so a return binds to the same `<audio>`. `active` false (call ended) drops all.
 */
export function useRetainedCallAudioSinkEntries(
  entries: readonly RemoteCallAudioSinkEntry<CallFeed>[],
  active: boolean,
): RetainedCallAudioSinkEntry<CallFeed>[] {
  /** Last committed list; render only reads it. */
  const committedRef =
    useRef<RetainedCallAudioSinkEntry<CallFeed>[]>(NO_RETAINED);
  const [graceTick, bumpGraceTick] = useReducer((n: number) => n + 1, 0);
  const retained = useMemo(
    () =>
      active
        ? retainRemoteCallAudioSinkEntries(
            committedRef.current,
            entries,
            Date.now(),
            TILE_SLOT_GRACE_MS,
          )
        : NO_RETAINED,
    // `graceTick` re-runs the expiry when nothing else changed.
    [active, entries, graceTick],
  );
  useLayoutEffect(() => {
    committedRef.current = retained;
  }, [retained]);
  useEffect(() => {
    const gone = retained
      .map((entry) => entry.goneSince)
      .filter((since): since is number => since !== null);
    if (gone.length === 0) return;
    const due = Math.min(...gone) + TILE_SLOT_GRACE_MS + 50 - Date.now();
    const timer = window.setTimeout(bumpGraceTick, Math.max(0, due));
    return () => window.clearTimeout(timer);
  }, [retained]);
  return retained;
}
