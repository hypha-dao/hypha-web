/**
 * Microphone and speaker choice in calls (#2797): which devices are listed, how the member's
 * choice is stored on this device and matched against the devices present now. Pure logic only;
 * the switching is in `use-call-microphone-device.ts` (livekit `switchActiveDevice`) and
 * `use-call-speaker-device.ts` (`setSinkId` on the call's own audio elements).
 *
 * The id + label matching and the fallback order are the camera's (#2789, `call-camera-device.ts`),
 * reused as they are; only the listing and the storage keys differ.
 */

import {
  cleanCallCameraLabel,
  parseSavedCallCamera,
  pickFallbackCamera,
  preferredCameraForCapture,
  resolvePreferredCamera,
  sameCallCameras,
} from './call-camera-device';

export type CallAudioDeviceKind = 'audioinput' | 'audiooutput';

/** A microphone or speaker as the picker shows it. `label` is empty before mic permission. */
export type CallAudioDevice = {
  deviceId: string;
  label: string;
  /**
   * Chromium's "Default" entry (`deviceId: 'default'`): follows the system's default device.
   * `label` is then the device it points at now ("Default - " removed).
   */
  systemDefault: boolean;
};

/** The stored choice: the id, and the label to find the device again if the browser renews ids. */
export type SavedCallAudioDevice = {
  deviceId: string;
  label: string;
};

export const CALL_MICROPHONE_DEVICE_STORAGE_KEY =
  'hypha-group-call-microphone-device-v1';
export const CALL_SPEAKER_DEVICE_STORAGE_KEY =
  'hypha-group-call-speaker-device-v1';

/** Chromium's id for the entry that follows the system default device. */
export const SYSTEM_DEFAULT_AUDIO_DEVICE_ID = 'default';
/** Chromium on Windows: the "Communications" role device; a second alias, not a device. */
const COMMUNICATIONS_AUDIO_DEVICE_ID = 'communications';
const DEFAULT_LABEL_PREFIX = /^default\s*-\s*/i;

type MediaDeviceInfoLike = Pick<MediaDeviceInfo, 'deviceId' | 'kind' | 'label'>;

/**
 * The microphones (`audioinput`) or speakers (`audiooutput`) from `enumerateDevices()`. Entries
 * without an id (placeholders before permission) and Chromium's "Communications" alias are
 * dropped; the "Default" entry is kept and marked.
 */
export function listCallAudioDevices(
  devices: readonly MediaDeviceInfoLike[],
  kind: CallAudioDeviceKind,
): CallAudioDevice[] {
  const seen = new Set<string>();
  const list: CallAudioDevice[] = [];
  for (const device of devices) {
    if (device.kind !== kind || !device.deviceId) continue;
    if (device.deviceId === COMMUNICATIONS_AUDIO_DEVICE_ID) continue;
    if (seen.has(device.deviceId)) continue;
    seen.add(device.deviceId);
    const systemDefault = device.deviceId === SYSTEM_DEFAULT_AUDIO_DEVICE_ID;
    const label = cleanCallCameraLabel(device.label ?? '');
    list.push({
      deviceId: device.deviceId,
      label: systemDefault ? label.replace(DEFAULT_LABEL_PREFIX, '') : label,
      systemDefault,
    });
  }
  return list;
}

/** Same devices in the same order with the same labels (avoids needless re-renders). */
export function sameCallAudioDevices(
  a: readonly CallAudioDevice[],
  b: readonly CallAudioDevice[],
): boolean {
  return sameCallCameras(a, b);
}

/**
 * The present device matching the stored choice: by id, else by label when exactly one device
 * has it. Null means the browser default.
 */
export function resolvePreferredAudioDevice(
  devices: readonly CallAudioDevice[],
  saved: SavedCallAudioDevice | null,
): string | null {
  return resolvePreferredCamera(devices, saved);
}

/** The device a new capture or output asks for; before permission the stored id as it is. */
export function preferredAudioDeviceForUse(
  devices: readonly CallAudioDevice[],
  saved: SavedCallAudioDevice | null,
): string | null {
  return preferredCameraForCapture(devices, saved);
}

/**
 * The microphone to use when `lostDeviceId` went away: the stored choice when present, else the
 * first other device (Chromium lists "Default" first). Null when none is left.
 */
export function pickFallbackAudioDevice(
  devices: readonly CallAudioDevice[],
  lostDeviceId: string | null,
  saved: SavedCallAudioDevice | null,
): string | null {
  return pickFallbackCamera(devices, lostDeviceId, saved);
}

/**
 * What to store for a picked device. The system default is not stored: picking it goes back to
 * the browser default, as for members who never chose.
 */
export function savedAudioDeviceFor(
  devices: readonly CallAudioDevice[],
  deviceId: string,
): SavedCallAudioDevice | null {
  if (deviceId === SYSTEM_DEFAULT_AUDIO_DEVICE_ID) return null;
  return {
    deviceId,
    label: devices.find((device) => device.deviceId === deviceId)?.label ?? '',
  };
}

/**
 * The `deviceId` constraint for a microphone: exact for a real device (fail rather than open
 * another one), plain for the system default (it has no exact meaning outside Chromium).
 */
export function microphoneDeviceConstraint(
  deviceId: string,
): ConstrainDOMString {
  return deviceId === SYSTEM_DEFAULT_AUDIO_DEVICE_ID
    ? deviceId
    : { exact: deviceId };
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readSavedCallAudioDevice(
  key: string,
  storage: StorageLike | null = defaultStorage(),
): SavedCallAudioDevice | null {
  if (!storage) return null;
  try {
    return parseSavedCallCamera(storage.getItem(key));
  } catch {
    return null;
  }
}

/** Stores the choice; null clears it (the browser default again). */
export function persistSavedCallAudioDevice(
  key: string,
  device: SavedCallAudioDevice | null,
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    if (device) {
      storage.setItem(key, JSON.stringify(device));
    } else {
      storage.removeItem(key);
    }
  } catch {
    // ignore persistence write failures (private mode, quota)
  }
}

/** A message about the microphone after a failed switch or an unplugged microphone. */
export type CallMicrophoneDeviceNotice =
  /** The picked microphone could not be opened; the previous one is back. */
  | { kind: 'switch_failed'; label: string }
  /** The picked microphone could not be opened and neither could the previous one: muted. */
  | { kind: 'switch_failed_muted'; label: string }
  /** The microphone in use went away; the call now uses `label`. */
  | { kind: 'disconnected_switched'; label: string }
  /** The microphone in use went away and no other microphone works: muted. */
  | { kind: 'disconnected_muted' };

/**
 * The options for restarting the microphone with a voice preset. livekit fills a missing
 * `deviceId` with the default device (`constraintsForOptions`), so the current one is kept.
 */
export function voicePresetRestartOptions<T extends object>(
  presetConstraints: T,
  currentDeviceId: ConstrainDOMString | undefined,
): T & { deviceId?: ConstrainDOMString } {
  return currentDeviceId
    ? { ...presetConstraints, deviceId: currentDeviceId }
    : { ...presetConstraints };
}
