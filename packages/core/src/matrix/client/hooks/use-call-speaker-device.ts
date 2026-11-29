'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type Room as LiveKitRoom,
  RoomEvent as LiveKitRoomEvent,
  supportsAudioOutputSelection,
} from 'livekit-client';
import {
  CALL_SPEAKER_DEVICE_STORAGE_KEY,
  type CallAudioDevice,
  listCallAudioDevices,
  persistSavedCallAudioDevice,
  preferredAudioDeviceForUse,
  readSavedCallAudioDevice,
  resolvePreferredAudioDevice,
  sameCallAudioDevices,
  savedAudioDeviceFor,
  type SavedCallAudioDevice,
} from './call-audio-device';

/**
 * #2797: the member's speaker in a call. Call audio plays from our own `<audio>` elements
 * (Matrix feed streams, #2708), not from elements livekit attaches, so livekit's
 * `switchActiveDevice('audiooutput')` does not reach it: the UI layer applies
 * `speakerOutputDeviceId` with `setSinkId` on every call audio element. Without a stored choice
 * the output stays the browser default, as before.
 */
export function useCallSpeakerDevice({ room }: { room: LiveKitRoom | null }) {
  /** False where the browser cannot choose the output (Safari, older Firefox): picker hidden. */
  const [speakerSelectionSupported, setSpeakerSelectionSupported] =
    useState(false);
  const [speakerDevices, setSpeakerDevices] = useState<CallAudioDevice[]>([]);
  const speakerDevicesRef = useRef<CallAudioDevice[]>([]);
  const [savedSpeaker, setSavedSpeaker] = useState<SavedCallAudioDevice | null>(
    null,
  );

  useEffect(() => {
    let supported = false;
    try {
      supported = supportsAudioOutputSelection();
    } catch {
      supported = false;
    }
    setSpeakerSelectionSupported(supported);
    setSavedSpeaker(readSavedCallAudioDevice(CALL_SPEAKER_DEVICE_STORAGE_KEY));
  }, []);

  /** Re-reads the speakers (listed once microphone permission is granted). */
  const refreshSpeakerDevices = useCallback(async (): Promise<
    CallAudioDevice[]
  > => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.enumerateDevices
    ) {
      return speakerDevicesRef.current;
    }
    try {
      const speakers = listCallAudioDevices(
        await navigator.mediaDevices.enumerateDevices(),
        'audiooutput',
      );
      if (!sameCallAudioDevices(speakers, speakerDevicesRef.current)) {
        speakerDevicesRef.current = speakers;
        setSpeakerDevices(speakers);
      }
      return speakers;
    } catch {
      return speakerDevicesRef.current;
    }
  }, []);

  /** The member picks a speaker; stored on this device. The system default clears the choice. */
  const setSpeakerDevice = useCallback(async (deviceId: string) => {
    const next = savedAudioDeviceFor(speakerDevicesRef.current, deviceId);
    setSavedSpeaker(next);
    persistSavedCallAudioDevice(CALL_SPEAKER_DEVICE_STORAGE_KEY, next);
  }, []);

  /** Speakers plugged in or out: re-list; an unplugged stored speaker falls back to the default. */
  useEffect(() => {
    if (!room) return;
    const onDevicesChanged = () => void refreshSpeakerDevices();
    room.on(LiveKitRoomEvent.MediaDevicesChanged, onDevicesChanged);
    void refreshSpeakerDevices();
    return () => {
      room.off(LiveKitRoomEvent.MediaDevicesChanged, onDevicesChanged);
    };
  }, [room, refreshSpeakerDevices]);

  /** The output for the call's audio elements; null = browser default (nothing applied). */
  const speakerOutputDeviceId = useMemo(
    () =>
      speakerSelectionSupported
        ? preferredAudioDeviceForUse(speakerDevices, savedSpeaker)
        : null,
    [savedSpeaker, speakerDevices, speakerSelectionSupported],
  );

  /** The speaker the picker marks: the stored one when present, else the first (the default). */
  const selectedSpeakerDeviceId = useMemo(
    () =>
      resolvePreferredAudioDevice(speakerDevices, savedSpeaker) ??
      speakerDevices[0]?.deviceId ??
      null,
    [savedSpeaker, speakerDevices],
  );

  return {
    speakerSelectionSupported,
    speakerDevices,
    selectedSpeakerDeviceId,
    speakerOutputDeviceId,
    setSpeakerDevice,
    refreshSpeakerDevices,
  };
}
