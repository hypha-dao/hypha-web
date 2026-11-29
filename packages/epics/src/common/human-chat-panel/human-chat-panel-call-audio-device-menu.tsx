'use client';

import type { ReactNode } from 'react';
import { Check, Loader2, Mic, Volume2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';
import type {
  CallAudioDevice,
  CallMicrophoneDeviceNotice,
} from '@hypha-platform/core/client';

/** Microphone or speaker choice from `useSpaceGroupCall` (#2797). */
export type CallAudioDeviceControl = {
  /** The devices on this device; the system default entry first in Chromium. */
  devices: CallAudioDevice[];
  /** The stored device when present, else the one in use; null = unknown (browser default). */
  selectedDeviceId: string | null;
  switching: boolean;
  onSelect: (deviceId: string) => void;
  /** The menu opened: re-read the devices (one may have been plugged in). */
  onMenuOpen: () => void;
};

export type CallAudioDeviceKind = 'microphone' | 'speaker';

/** The picker's name for a device; unnamed ones are numbered in list order. */
export function useCallAudioDeviceName() {
  const t = useTranslations('HumanChatPanel');
  return (
    kind: CallAudioDeviceKind,
    devices: readonly CallAudioDevice[],
    deviceId: string | null,
  ) => {
    const index = devices.findIndex((device) => device.deviceId === deviceId);
    if (index < 0) return null;
    const device = devices[index]!;
    if (device.systemDefault) {
      return device.label
        ? t('callAudioDeviceSystemDefault', { device: device.label })
        : t('callAudioDeviceSystemDefaultPlain');
    }
    if (device.label) return device.label;
    return kind === 'speaker'
      ? t('callSpeakerUnnamed', { number: index + 1 })
      : t('callMicrophoneUnnamed', { number: index + 1 });
  };
}

/**
 * Microphone or speaker list for the Settings menu and the More menus (#2797). Names only (no
 * level meter or test sound, callout 3); a single device is listed too (callout 1), as for cameras.
 */
export function CallAudioDeviceMenuBody({
  kind,
  control,
  dark,
  backButton,
  onDone,
}: {
  kind: CallAudioDeviceKind;
  control: CallAudioDeviceControl;
  dark: boolean;
  /** Sub-view: back arrow shown inline with the heading. */
  backButton?: ReactNode;
  /** Close the menu after a choice. */
  onDone: () => void;
}) {
  const t = useTranslations('HumanChatPanel');
  const deviceName = useCallAudioDeviceName();
  const hintClass = cn(
    'px-2 py-1.5 text-[11px] leading-snug',
    dark ? 'text-zinc-400' : 'text-muted-foreground',
  );
  const speaker = kind === 'speaker';
  const ItemIcon = speaker ? Volume2 : Mic;
  return (
    <>
      <div className="flex items-center gap-1">
        {backButton}
        <p
          className={cn(
            'py-1.5 text-sm font-semibold',
            backButton ? 'pr-2' : 'px-2',
          )}
        >
          {speaker ? t('callSpeakerLabel') : t('callMicrophoneLabel')}
        </p>
      </div>
      <div className="-mx-0 my-1 h-px bg-neutral-6" />
      {control.devices.length === 0 ? (
        <p className={hintClass}>
          {speaker ? t('callSpeakerListEmpty') : t('callMicrophoneListEmpty')}
        </p>
      ) : (
        control.devices.map((device) => {
          const selected = device.deviceId === control.selectedDeviceId;
          const name = deviceName(kind, control.devices, device.deviceId);
          return (
            <button
              key={device.deviceId}
              type="button"
              role="menuitemradio"
              aria-checked={selected}
              disabled={control.switching}
              onClick={() => {
                if (!selected) control.onSelect(device.deviceId);
                onDone();
              }}
              className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-1 transition-colors hover:bg-muted/80 disabled:cursor-wait"
            >
              <span className="inline-flex min-w-0 items-center gap-2">
                <ItemIcon className="h-4 w-4 shrink-0" aria-hidden />
                {/* Full name on hover: long names are cut in narrow menus (PiP). */}
                <span className="truncate" title={name ?? undefined}>
                  {name}
                </span>
              </span>
              {selected ? (
                control.switching ? (
                  <Loader2
                    className="h-4 w-4 shrink-0 animate-spin"
                    aria-label={t('callMicrophoneSwitching')}
                  />
                ) : (
                  <Check
                    className={cn(
                      'h-4 w-4 shrink-0',
                      dark ? 'text-white' : 'text-foreground',
                    )}
                  />
                )
              ) : null}
            </button>
          );
        })
      )}
    </>
  );
}

/** The call-banner text for a microphone notice (failed switch, unplugged microphone). */
export function useCallMicrophoneNoticeText() {
  const t = useTranslations('HumanChatPanel');
  return (notice: CallMicrophoneDeviceNotice): string => {
    switch (notice.kind) {
      case 'switch_failed':
        return t('callMicrophoneNoticeSwitchFailed', {
          microphone:
            notice.label || t('callMicrophoneNoticeSelectedMicrophone'),
        });
      case 'switch_failed_muted':
        return t('callMicrophoneNoticeSwitchFailedMuted', {
          microphone:
            notice.label || t('callMicrophoneNoticeSelectedMicrophone'),
        });
      case 'disconnected_switched':
        return t('callMicrophoneNoticeDisconnectedSwitched', {
          microphone: notice.label || t('callMicrophoneNoticeOtherMicrophone'),
        });
      case 'disconnected_muted':
        return t('callMicrophoneNoticeDisconnectedMuted');
    }
  };
}

/** Builds the microphone control from `useSpaceGroupCall` / `useGlobalCallDock` values. */
export function toCallMicrophoneDeviceControl(call: {
  microphoneDevices: CallAudioDevice[];
  selectedMicrophoneDeviceId: string | null;
  microphoneSwitching: boolean;
  setMicrophoneDevice: (deviceId: string) => Promise<void>;
  refreshMicrophoneDevices: () => Promise<unknown>;
}): CallAudioDeviceControl {
  return {
    devices: call.microphoneDevices,
    selectedDeviceId: call.selectedMicrophoneDeviceId,
    switching: call.microphoneSwitching,
    onSelect: (deviceId) => {
      void call.setMicrophoneDevice(deviceId);
    },
    // The hook's stable refresh: the list is re-read when the menu opens, not on every render.
    onMenuOpen: call.refreshMicrophoneDevices,
  };
}

/**
 * Builds the speaker control; null (no picker) where the browser cannot choose the output or
 * lists no speakers (callout 2 default: hidden).
 */
export function toCallSpeakerDeviceControl(call: {
  speakerSelectionSupported: boolean;
  speakerDevices: CallAudioDevice[];
  selectedSpeakerDeviceId: string | null;
  setSpeakerDevice: (deviceId: string) => Promise<void>;
  refreshSpeakerDevices: () => Promise<unknown>;
}): CallAudioDeviceControl | null {
  if (!call.speakerSelectionSupported || call.speakerDevices.length === 0) {
    return null;
  }
  return {
    devices: call.speakerDevices,
    selectedDeviceId: call.selectedSpeakerDeviceId,
    switching: false,
    onSelect: (deviceId) => {
      void call.setSpeakerDevice(deviceId);
    },
    // The hook's stable refresh: the list is re-read when the menu opens, not on every render.
    onMenuOpen: call.refreshSpeakerDevices,
  };
}
