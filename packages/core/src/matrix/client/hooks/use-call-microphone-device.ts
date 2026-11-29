'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type LocalAudioTrack,
  type Room as LiveKitRoom,
  RoomEvent as LiveKitRoomEvent,
  Track,
  TrackEvent,
} from 'livekit-client';
import {
  CALL_MICROPHONE_DEVICE_STORAGE_KEY,
  type CallAudioDevice,
  type CallMicrophoneDeviceNotice,
  listCallAudioDevices,
  microphoneDeviceConstraint,
  persistSavedCallAudioDevice,
  pickFallbackAudioDevice,
  preferredAudioDeviceForUse,
  readSavedCallAudioDevice,
  resolvePreferredAudioDevice,
  sameCallAudioDevices,
  savedAudioDeviceFor,
  type SavedCallAudioDevice,
  SYSTEM_DEFAULT_AUDIO_DEVICE_ID,
} from './call-audio-device';
import {
  constraintDeviceId,
  waitForCameraRecovery,
} from './call-camera-device';
import {
  constraintsForVoicePreset,
  type SpaceGroupCallVoiceProcessingPreset,
} from './voice-processing-constraints';

/** How long to wait for livekit's own recovery of an ended microphone before acting. */
const MIC_RECOVERY_TIMEOUT_MS = 5_000;

function micTrackOf(lkRoom: LiveKitRoom | null): LocalAudioTrack | undefined {
  return lkRoom?.localParticipant.getTrackPublication(Track.Source.Microphone)
    ?.track as LocalAudioTrack | undefined;
}

function logMicDebug(step: string, data: Record<string, unknown> = {}) {
  if (process.env.NODE_ENV === 'development') {
    console.debug(`[hypha.group_call] microphone-device:${step}`, data);
  }
}

/**
 * #2797: the member's microphone in a call. livekit's `switchActiveDevice('audioinput')` changes
 * only the `deviceId` of the track's constraints, so the voice-processing preset stays; a muted
 * microphone records the change and applies it on unmute (mute state kept). Without a stored
 * choice nothing changes (browser default, as before).
 */
export function useCallMicrophoneDevice({
  room,
  liveKitRoomRef,
  voiceProcessingPresetRef,
  onMicrophoneChanged,
}: {
  /** The call's LiveKit room (state, for listeners); null outside a call. */
  room: LiveKitRoom | null;
  liveKitRoomRef: { current: LiveKitRoom | null };
  voiceProcessingPresetRef: { current: SpaceGroupCallVoiceProcessingPreset };
  /** After a switch or recovery: re-read mute state, refresh feeds. */
  onMicrophoneChanged: (lkRoom: LiveKitRoom) => void;
}) {
  const [microphoneDevices, setMicrophoneDevices] = useState<CallAudioDevice[]>(
    [],
  );
  const microphoneDevicesRef = useRef<CallAudioDevice[]>([]);
  /** The device the microphone captures from, or will on unmute; null without a mic track. */
  const [activeMicrophoneDeviceId, setActiveMicrophoneDeviceId] = useState<
    string | null
  >(null);
  /** The member's stored microphone; null = browser default. Only the member changes it. */
  const [savedMicrophone, setSavedMicrophone] =
    useState<SavedCallAudioDevice | null>(null);
  const savedMicrophoneRef = useRef<SavedCallAudioDevice | null>(null);
  const [microphoneSwitching, setMicrophoneSwitching] = useState(false);
  const [microphoneDeviceNotice, setMicrophoneDeviceNotice] =
    useState<CallMicrophoneDeviceNotice | null>(null);
  /** Switches, unplug recovery, device changes and preset restarts run one at a time. */
  const chainRef = useRef<Promise<unknown>>(Promise.resolve());
  /** Counts the member's mute/unmute changes that took effect: recovery never overrides one. */
  const memberMuteRequestRef = useRef(0);
  const onChangedRef = useRef(onMicrophoneChanged);
  onChangedRef.current = onMicrophoneChanged;

  useEffect(() => {
    const saved = readSavedCallAudioDevice(CALL_MICROPHONE_DEVICE_STORAGE_KEY);
    savedMicrophoneRef.current = saved;
    setSavedMicrophone(saved);
  }, []);

  /** Runs microphone work one task at a time, in order. Also used for voice-preset restarts. */
  const runMicrophoneDeviceTask = useCallback(
    <T>(task: () => Promise<T>): Promise<T> => {
      const run = chainRef.current.then(task, task);
      chainRef.current = run.catch(() => undefined);
      return run;
    },
    [],
  );

  /** Re-reads the microphones without asking for permission. */
  const refreshMicrophoneDevices = useCallback(async (): Promise<
    CallAudioDevice[]
  > => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.enumerateDevices
    ) {
      return microphoneDevicesRef.current;
    }
    try {
      const mics = listCallAudioDevices(
        await navigator.mediaDevices.enumerateDevices(),
        'audioinput',
      );
      if (!sameCallAudioDevices(mics, microphoneDevicesRef.current)) {
        microphoneDevicesRef.current = mics;
        setMicrophoneDevices(mics);
      }
      return mics;
    } catch {
      return microphoneDevicesRef.current;
    }
  }, []);

  /**
   * The microphone in use. A muted track keeps its old capture until unmute, so the device it
   * will use (its constraint) counts when that device is listed.
   */
  const readActiveMicrophoneDeviceId = useCallback(
    async (lkRoom: LiveKitRoom | null): Promise<string | null> => {
      const track = micTrackOf(lkRoom);
      let id: string | null = null;
      if (track) {
        const wanted = constraintDeviceId(track.constraints.deviceId);
        const actual =
          (await track.getDeviceId(false).catch(() => undefined)) ?? null;
        id =
          track.isMuted &&
          wanted &&
          microphoneDevicesRef.current.some((mic) => mic.deviceId === wanted)
            ? wanted
            : actual ?? wanted;
      }
      setActiveMicrophoneDeviceId(id);
      return id;
    },
    [],
  );

  const microphoneLabel = useCallback(
    (deviceId: string | null) =>
      microphoneDevicesRef.current.find((mic) => mic.deviceId === deviceId)
        ?.label ?? '',
    [],
  );

  const afterMicrophoneChange = useCallback(
    async (lkRoom: LiveKitRoom) => {
      await readActiveMicrophoneDeviceId(lkRoom);
      onChangedRef.current(lkRoom);
    },
    [readActiveMicrophoneDeviceId],
  );

  /**
   * Before the microphone is first enabled in a room (join): a new track uses the room defaults,
   * so the stored microphone goes there. A plain id is tried exactly, then as a preference
   * (livekit `createLocalTracks`), so a stored microphone that is gone falls back to the default.
   */
  const prepareMicrophoneForEnable = useCallback(
    async (lkRoom: LiveKitRoom) => {
      const saved = savedMicrophoneRef.current;
      if (!saved || micTrackOf(lkRoom)) return;
      const mics = await refreshMicrophoneDevices();
      const preferred = preferredAudioDeviceForUse(mics, saved);
      if (!preferred) return;
      lkRoom.options.audioCaptureDefaults = {
        ...lkRoom.options.audioCaptureDefaults,
        deviceId: preferred,
      };
    },
    [refreshMicrophoneDevices],
  );

  /**
   * Switches the microphone. livekit stops the old capture before opening the new one, so a
   * failure leaves no microphone: the previous one comes back, or the microphone is muted.
   */
  const switchMicrophone = useCallback(
    async (
      lkRoom: LiveKitRoom,
      deviceId: string,
      previousId: string | null,
    ): Promise<'switched' | 'reverted' | 'muted'> => {
      try {
        await lkRoom.switchActiveDevice(
          'audioinput',
          deviceId,
          deviceId !== SYSTEM_DEFAULT_AUDIO_DEVICE_ID,
        );
        return 'switched';
      } catch (err) {
        logMicDebug('switch-failed', {
          message: err instanceof Error ? err.message : String(err),
        });
      }
      if (previousId && previousId !== deviceId) {
        try {
          await lkRoom.switchActiveDevice(
            'audioinput',
            previousId,
            previousId !== SYSTEM_DEFAULT_AUDIO_DEVICE_ID,
          );
          return 'reverted';
        } catch (err) {
          logMicDebug('revert-failed', {
            message: err instanceof Error ? err.message : String(err),
          });
        }
      }
      await lkRoom.localParticipant
        .setMicrophoneEnabled(false)
        .catch(() => undefined);
      return 'muted';
    },
    [],
  );

  /**
   * The member picks a microphone. Stored on this device and used for later calls; switched live
   * (a muted microphone switches on unmute). The system default clears the stored choice.
   */
  const setMicrophoneDevice = useCallback(
    (deviceId: string) =>
      runMicrophoneDeviceTask(async () => {
        const previousSaved = savedMicrophoneRef.current;
        const next = savedAudioDeviceFor(
          microphoneDevicesRef.current,
          deviceId,
        );
        savedMicrophoneRef.current = next;
        setSavedMicrophone(next);
        persistSavedCallAudioDevice(CALL_MICROPHONE_DEVICE_STORAGE_KEY, next);
        setMicrophoneDeviceNotice(null);
        const lkRoom = liveKitRoomRef.current;
        if (!lkRoom || !micTrackOf(lkRoom)) return;
        const previousId = await readActiveMicrophoneDeviceId(lkRoom);
        if (previousId === deviceId) return;
        setMicrophoneSwitching(true);
        try {
          const outcome = await switchMicrophone(lkRoom, deviceId, previousId);
          if (outcome !== 'switched') {
            savedMicrophoneRef.current = previousSaved;
            setSavedMicrophone(previousSaved);
            persistSavedCallAudioDevice(
              CALL_MICROPHONE_DEVICE_STORAGE_KEY,
              previousSaved,
            );
            const label = microphoneLabel(deviceId);
            setMicrophoneDeviceNotice(
              outcome === 'muted'
                ? { kind: 'switch_failed_muted', label }
                : { kind: 'switch_failed', label },
            );
          }
        } finally {
          setMicrophoneSwitching(false);
          await afterMicrophoneChange(lkRoom);
        }
      }),
    [
      afterMicrophoneChange,
      liveKitRoomRef,
      microphoneLabel,
      readActiveMicrophoneDeviceId,
      runMicrophoneDeviceTask,
      switchMicrophone,
    ],
  );

  /**
   * The microphone in use stopped (unplugged). livekit restarts an unmuted microphone on the
   * system default by itself, but with `{ deviceId: 'default' }` only: the voice preset is dropped
   * (livekit `LocalParticipant.handleTrackEnded`); it mutes when that fails. Then the microphone
   * moves to the stored choice if present, else another one, with the preset (callout 5 default:
   * switch automatically and tell the member).
   */
  const handleMicrophoneCaptureEnded = useCallback(
    (
      lkRoom: LiveKitRoom,
      track: LocalAudioTrack,
      lostDeviceId: string | null,
      wasMuted: boolean,
      recovery: Promise<'restarted' | 'muted' | 'timeout'>,
      muteRequestAtEnd: number,
    ) =>
      runMicrophoneDeviceTask(async () => {
        const outcome = await recovery;
        /** The member muted or unmuted since the capture ended: the mute state is theirs. */
        const memberActed = () =>
          memberMuteRequestRef.current !== muteRequestAtEnd;
        if (liveKitRoomRef.current !== lkRoom || micTrackOf(lkRoom) !== track) {
          return;
        }
        const mics = await refreshMicrophoneDevices();
        // "Default" stays listed and now points at another device: it is still a fallback.
        const target = pickFallbackAudioDevice(
          mics,
          lostDeviceId === SYSTEM_DEFAULT_AUDIO_DEVICE_ID ? null : lostDeviceId,
          savedMicrophoneRef.current,
        );
        logMicDebug('capture-ended', {
          outcome,
          wasMuted,
          hasTarget: !!target,
        });
        if (!target) {
          if (!wasMuted && !memberActed()) {
            await lkRoom.localParticipant
              .setMicrophoneEnabled(false)
              .catch(() => undefined);
            setMicrophoneDeviceNotice({ kind: 'disconnected_muted' });
          }
          await afterMicrophoneChange(lkRoom);
          return;
        }
        let ok = true;
        try {
          if (wasMuted || track.isMuted) {
            // Recorded only; applied (with the preset) on the next unmute.
            await lkRoom.switchActiveDevice(
              'audioinput',
              target,
              target !== SYSTEM_DEFAULT_AUDIO_DEVICE_ID,
            );
            if (!wasMuted && !memberActed()) {
              // livekit muted it because the default failed: the member was talking, so unmute.
              await lkRoom.localParticipant.setMicrophoneEnabled(true);
            }
          } else {
            // livekit's restart dropped the preset: restart once more with it.
            lkRoom.options.audioCaptureDefaults = {
              ...lkRoom.options.audioCaptureDefaults,
              deviceId: microphoneDeviceConstraint(target),
            };
            await track.restartTrack({
              ...constraintsForVoicePreset(voiceProcessingPresetRef.current),
              deviceId: microphoneDeviceConstraint(target),
            });
          }
        } catch (err) {
          ok = false;
          logMicDebug('fallback-failed', {
            message: err instanceof Error ? err.message : String(err),
          });
        }
        if (!ok && !wasMuted && !memberActed()) {
          await lkRoom.localParticipant
            .setMicrophoneEnabled(false)
            .catch(() => undefined);
          setMicrophoneDeviceNotice({ kind: 'disconnected_muted' });
        } else if (ok) {
          setMicrophoneDeviceNotice({
            kind: 'disconnected_switched',
            label: microphoneLabel(target),
          });
        }
        await afterMicrophoneChange(lkRoom);
      }),
    [
      afterMicrophoneChange,
      liveKitRoomRef,
      microphoneLabel,
      refreshMicrophoneDevices,
      runMicrophoneDeviceTask,
      voiceProcessingPresetRef,
    ],
  );

  /**
   * Microphones were plugged in or out. livekit may move the microphone to another device on its
   * own (`Room.selectDefaultDevices`, mostly Firefox); the stored choice wins while it is plugged
   * in, also when it comes back after an unplug. Without a stored choice nothing changes. An
   * unplugged microphone in use is handled by `handleMicrophoneCaptureEnded`.
   */
  const handleMicrophoneDevicesChanged = useCallback(
    (lkRoom: LiveKitRoom) =>
      runMicrophoneDeviceTask(async () => {
        const mics = await refreshMicrophoneDevices();
        if (liveKitRoomRef.current !== lkRoom) return;
        const activeId = await readActiveMicrophoneDeviceId(lkRoom);
        if (!micTrackOf(lkRoom)) return;
        if (!mics.some((mic) => mic.deviceId === activeId)) return;
        const preferred = resolvePreferredAudioDevice(
          mics,
          savedMicrophoneRef.current,
        );
        if (!preferred || preferred === activeId) return;
        logMicDebug('restore-choice');
        const outcome = await switchMicrophone(lkRoom, preferred, activeId);
        if (outcome === 'muted') {
          setMicrophoneDeviceNotice({ kind: 'disconnected_muted' });
        }
        await afterMicrophoneChange(lkRoom);
      }),
    [
      afterMicrophoneChange,
      liveKitRoomRef,
      readActiveMicrophoneDeviceId,
      refreshMicrophoneDevices,
      runMicrophoneDeviceTask,
      switchMicrophone,
    ],
  );

  /** Device events of the call's LiveKit room and its microphone track. */
  useEffect(() => {
    if (!room) {
      setActiveMicrophoneDeviceId(null);
      setMicrophoneDeviceNotice(null);
      setMicrophoneSwitching(false);
      return;
    }
    let watchedTrack: LocalAudioTrack | null = null;
    const onEnded = () => {
      const track = watchedTrack;
      if (!track) return;
      // Read now: livekit's own restart replaces the capture right away.
      const lostDeviceId =
        track.mediaStreamTrack?.getSettings().deviceId ??
        constraintDeviceId(track.constraints.deviceId);
      const wasMuted = track.isMuted;
      // Listen before queueing: livekit's restart may finish while earlier tasks run.
      const recovery = waitForCameraRecovery(track, MIC_RECOVERY_TIMEOUT_MS);
      void handleMicrophoneCaptureEnded(
        room,
        track,
        lostDeviceId ?? null,
        wasMuted,
        recovery,
        memberMuteRequestRef.current,
      );
    };
    const watchMicrophoneTrack = () => {
      const track = micTrackOf(room) ?? null;
      if (track !== watchedTrack) {
        watchedTrack?.off(TrackEvent.Ended, onEnded);
        watchedTrack = track;
        watchedTrack?.on(TrackEvent.Ended, onEnded);
      }
      void readActiveMicrophoneDeviceId(room);
    };
    const onDevicesChanged = () => void handleMicrophoneDevicesChanged(room);
    const onActiveDeviceChanged = (kind: MediaDeviceKind) => {
      if (kind === 'audioinput') void readActiveMicrophoneDeviceId(room);
    };
    room.on(LiveKitRoomEvent.MediaDevicesChanged, onDevicesChanged);
    room.on(LiveKitRoomEvent.ActiveDeviceChanged, onActiveDeviceChanged);
    room.on(LiveKitRoomEvent.LocalTrackPublished, watchMicrophoneTrack);
    room.on(LiveKitRoomEvent.LocalTrackUnpublished, watchMicrophoneTrack);
    watchMicrophoneTrack();
    void refreshMicrophoneDevices();
    return () => {
      room.off(LiveKitRoomEvent.MediaDevicesChanged, onDevicesChanged);
      room.off(LiveKitRoomEvent.ActiveDeviceChanged, onActiveDeviceChanged);
      room.off(LiveKitRoomEvent.LocalTrackPublished, watchMicrophoneTrack);
      room.off(LiveKitRoomEvent.LocalTrackUnpublished, watchMicrophoneTrack);
      watchedTrack?.off(TrackEvent.Ended, onEnded);
    };
  }, [
    room,
    handleMicrophoneCaptureEnded,
    handleMicrophoneDevicesChanged,
    readActiveMicrophoneDeviceId,
    refreshMicrophoneDevices,
  ]);

  /** The microphone the picker marks: the stored one when present, else the one in use. */
  const selectedMicrophoneDeviceId = useMemo(
    () =>
      resolvePreferredAudioDevice(microphoneDevices, savedMicrophone) ??
      activeMicrophoneDeviceId,
    [activeMicrophoneDeviceId, microphoneDevices, savedMicrophone],
  );

  /** The member's mute or unmute took effect (call after it succeeded). */
  const noteMicrophoneMuteRequest = useCallback(() => {
    memberMuteRequestRef.current += 1;
  }, []);

  const dismissMicrophoneDeviceNotice = useCallback(() => {
    setMicrophoneDeviceNotice(null);
  }, []);

  return {
    microphoneDevices,
    selectedMicrophoneDeviceId,
    microphoneSwitching,
    microphoneDeviceNotice,
    setMicrophoneDevice,
    refreshMicrophoneDevices,
    dismissMicrophoneDeviceNotice,
    prepareMicrophoneForEnable,
    runMicrophoneDeviceTask,
    noteMicrophoneMuteRequest,
  };
}
