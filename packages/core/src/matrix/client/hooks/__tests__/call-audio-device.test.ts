import { describe, expect, it } from 'vitest';
import {
  CALL_MICROPHONE_DEVICE_STORAGE_KEY,
  listCallAudioDevices,
  microphoneDeviceConstraint,
  persistSavedCallAudioDevice,
  pickFallbackAudioDevice,
  preferredAudioDeviceForUse,
  readSavedCallAudioDevice,
  resolvePreferredAudioDevice,
  savedAudioDeviceFor,
  voicePresetRestartOptions,
} from '../call-audio-device';

const device = (
  deviceId: string,
  label: string,
  kind: MediaDeviceKind = 'audioinput',
) => ({ deviceId, label, kind });

const mic = (deviceId: string, label: string, systemDefault = false) => ({
  deviceId,
  label,
  systemDefault,
});

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    data,
  };
}

describe('listCallAudioDevices', () => {
  const chromeWindows = [
    device('default', 'Default - Headset Mic (Jabra Evolve 20) (0b0e:0300)'),
    device('communications', 'Communications - Headset Mic (Jabra Evolve 20)'),
    device('a', 'Headset Mic (Jabra Evolve 20) (0b0e:0300)'),
    device('a', 'Headset Mic (Jabra Evolve 20) (0b0e:0300)'),
    device('b', 'Microphone Array (Realtek)'),
    device('', ''),
    device('cam', 'HD Webcam', 'videoinput'),
    device('out', 'Speakers', 'audiooutput'),
  ];

  it('lists microphones: Default kept and marked, Communications, placeholders, duplicates and other kinds dropped', () => {
    expect(listCallAudioDevices(chromeWindows, 'audioinput')).toEqual([
      mic('default', 'Headset Mic (Jabra Evolve 20)', true),
      mic('a', 'Headset Mic (Jabra Evolve 20)'),
      mic('b', 'Microphone Array (Realtek)'),
    ]);
  });

  it('lists speakers with the same rules', () => {
    expect(
      listCallAudioDevices(
        [
          device('default', 'Default - Speakers (Realtek)', 'audiooutput'),
          device('communications', 'Communications - X', 'audiooutput'),
          device('s1', 'Speakers (Realtek)', 'audiooutput'),
          device('m', 'Mic'),
        ],
        'audiooutput',
      ),
    ).toEqual([
      mic('default', 'Speakers (Realtek)', true),
      mic('s1', 'Speakers (Realtek)'),
    ]);
  });

  it('keeps Firefox/Safari lists (no Default entry) as they are', () => {
    expect(
      listCallAudioDevices(
        [device('x1', 'Built-in Microphone'), device('x2', 'USB Mic')],
        'audioinput',
      ),
    ).toEqual([mic('x1', 'Built-in Microphone'), mic('x2', 'USB Mic')]);
  });
});

describe('stored choice', () => {
  const mics = [
    mic('default', 'USB Mic', true),
    mic('usb', 'USB Mic'),
    mic('builtin', 'Built-in'),
  ];

  it('picking the system default stores nothing (browser default as before)', () => {
    expect(savedAudioDeviceFor(mics, 'default')).toBeNull();
  });

  it('picking a device stores its id and label', () => {
    expect(savedAudioDeviceFor(mics, 'usb')).toEqual({
      deviceId: 'usb',
      label: 'USB Mic',
    });
  });

  it('resolves by id, then by a unique label (renewed ids), else the default', () => {
    expect(
      resolvePreferredAudioDevice(mics, { deviceId: 'usb', label: 'x' }),
    ).toBe('usb');
    expect(
      resolvePreferredAudioDevice(mics, { deviceId: 'old', label: 'Built-in' }),
    ).toBe('builtin');
    expect(
      resolvePreferredAudioDevice(mics, { deviceId: 'gone', label: 'Gone' }),
    ).toBeNull();
    expect(resolvePreferredAudioDevice(mics, null)).toBeNull();
  });

  it('uses the stored id as it is before permission (no ids listed yet)', () => {
    expect(
      preferredAudioDeviceForUse([], { deviceId: 'usb', label: 'USB Mic' }),
    ).toBe('usb');
    expect(preferredAudioDeviceForUse([], null)).toBeNull();
  });

  it('round-trips through storage and survives broken storage', () => {
    const storage = memoryStorage();
    persistSavedCallAudioDevice(
      CALL_MICROPHONE_DEVICE_STORAGE_KEY,
      { deviceId: 'usb', label: 'USB Mic' },
      storage,
    );
    expect(
      readSavedCallAudioDevice(CALL_MICROPHONE_DEVICE_STORAGE_KEY, storage),
    ).toEqual({ deviceId: 'usb', label: 'USB Mic' });
    persistSavedCallAudioDevice(
      CALL_MICROPHONE_DEVICE_STORAGE_KEY,
      null,
      storage,
    );
    expect(storage.data.size).toBe(0);

    const throwing = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    expect(
      readSavedCallAudioDevice(CALL_MICROPHONE_DEVICE_STORAGE_KEY, throwing),
    ).toBeNull();
    expect(() =>
      persistSavedCallAudioDevice(
        CALL_MICROPHONE_DEVICE_STORAGE_KEY,
        { deviceId: 'usb', label: '' },
        throwing,
      ),
    ).not.toThrow();
    expect(
      readSavedCallAudioDevice(
        CALL_MICROPHONE_DEVICE_STORAGE_KEY,
        memoryStorage({ [CALL_MICROPHONE_DEVICE_STORAGE_KEY]: '{not json' }),
      ),
    ).toBeNull();
  });
});

describe('pickFallbackAudioDevice', () => {
  it('prefers the stored microphone, else the first other one (Default first in Chromium)', () => {
    const mics = [
      mic('default', 'Built-in', true),
      mic('builtin', 'Built-in'),
      mic('usb2', 'USB 2'),
    ];
    expect(
      pickFallbackAudioDevice(mics, 'usb1', { deviceId: 'usb2', label: '' }),
    ).toBe('usb2');
    expect(
      pickFallbackAudioDevice(mics, 'usb1', { deviceId: 'usb1', label: '' }),
    ).toBe('default');
    expect(pickFallbackAudioDevice([], 'usb1', null)).toBeNull();
  });
});

describe('microphoneDeviceConstraint', () => {
  it('is exact for a device and plain for the system default', () => {
    expect(microphoneDeviceConstraint('usb')).toEqual({ exact: 'usb' });
    expect(microphoneDeviceConstraint('default')).toBe('default');
  });
});

describe('voicePresetRestartOptions', () => {
  const preset = {
    autoGainControl: false,
    echoCancellation: true,
    noiseSuppression: true,
    voiceIsolation: true,
  };

  it('keeps the current microphone when the preset restarts the track', () => {
    expect(voicePresetRestartOptions(preset, { exact: 'usb' })).toEqual({
      ...preset,
      deviceId: { exact: 'usb' },
    });
  });

  it('leaves the device to livekit (default) when none is set, without mutating the preset', () => {
    const options = voicePresetRestartOptions(preset, undefined);
    expect(options).toEqual(preset);
    expect(options).not.toBe(preset);
  });
});
