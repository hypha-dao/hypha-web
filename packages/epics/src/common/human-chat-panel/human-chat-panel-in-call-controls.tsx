'use client';

import {
  Fragment,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import {
  AudioLines,
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  Disc,
  FileText,
  Loader2,
  Mic,
  Volume2,
  MicOff,
  MicVocal,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Square,
  Ellipsis,
  Heart,
  Video,
  VideoOff,
} from 'lucide-react';
import { CallHangUpIcon } from './call-hang-up-icon';
import {
  CallBackgroundEffectMenuBody,
  type CallBackgroundEffectControl,
  CallBackgroundEffectTriggerIcon,
} from './human-chat-panel-call-background-effect-menu';
import {
  CallCameraMenuBody,
  type CallCameraDeviceControl,
  useCallCameraName,
} from './human-chat-panel-call-camera-menu';
import {
  CallAudioDeviceMenuBody,
  type CallAudioDeviceControl,
  useCallAudioDeviceName,
} from './human-chat-panel-call-audio-device-menu';
import { useTranslations } from 'next-intl';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  useIsMobile,
  usePrefersCoarsePointer,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import {
  getCallControlsPhase,
  type CallRecordingCaptureWarning,
  type SpaceGroupCallCaptureMode,
  type SpaceGroupCallRecordingStatus,
  type SpaceGroupCallState,
} from '@hypha-platform/core/client';
import { HumanChatPanelCallReactPopover } from './human-chat-panel-call-react-popover';
import type { CallMood } from '@hypha-platform/core/client';
import { CallStateIcon } from './call-state-icons';
import { HumanChatPanelCallScreenshareMenu } from './human-chat-panel-call-screenshare-menu';
import { HumanChatPanelCallShareQualityMenu } from './human-chat-panel-call-share-quality-menu';
import {
  callAccentAlertActionButtonClassName,
  callAccentAlertText,
} from './call-accent-alert-styles';
import { useShareQualityPicker } from './call-share-quality-store';
import {
  announceCallMenuOpen,
  onOtherCallMenuOpen,
} from './call-menu-exclusive';
import { callMenuRowClass } from './call-menu-row';
import {
  persistCallSettingsDrawerOpen,
  readCallSettingsDrawerOpen,
} from './call-settings-drawer';
import {
  resolveCallControlsOverflow,
  type CallControlsOverflowId,
} from './call-surface-chrome';
import {
  callToolbarPopoverPositionClass,
  type CallToolbarPopoverSide,
} from './call-toolbar-popover';

/** The floating bar of the call surface (#2597): its axis, size and where its menus open. */
export type CallFloatingControlsLayout = {
  orientation: 'horizontal' | 'vertical';
  /** 44 touch, 40 large views, 36 docked, 32 PiP. */
  buttonPx: 32 | 36 | 40 | 44;
  /** Side the menus open on (into the call). */
  popoverSide: CallToolbarPopoverSide;
  /** Room along the bar's axis (below it the bar wraps; Leave is never cut off). */
  availablePx: number;
  /** Small window (dock, PiP, phone): tile-sized corners of 6 px instead of 8 px. */
  compact?: boolean;
  /**
   * Where the settings drawer is drawn (the right edge of the surface). Without it the controls
   * keep every button in the bar, with More (own-share panel, no drawer room).
   */
  drawerHost?: HTMLElement | null;
  /** In the Document PiP window: menus are fixed to the window. */
  pip?: boolean;
  /** The layout picker, in the settings drawer. */
  layoutSlot?: ReactNode;
  /** The grip that moves the bar to another edge (first in the bar). */
  gripSlot?: ReactNode;
};

/** Literal classes (Tailwind only generates what it sees), explicit px: the spacing tokens are remapped. */
const FLOATING_BUTTON_SIZE: Record<
  CallFloatingControlsLayout['buttonPx'],
  string
> = {
  32: 'h-[32px] w-[32px] min-h-[32px] min-w-[32px]',
  36: 'h-[36px] w-[36px] min-h-[36px] min-w-[36px]',
  40: 'h-[40px] w-[40px] min-h-[40px] min-w-[40px]',
  44: 'h-[44px] w-[44px] min-h-[44px] min-w-[44px]',
};
const FLOATING_ICON_SIZE: Record<
  CallFloatingControlsLayout['buttonPx'],
  string
> = {
  32: 'h-[15px] w-[15px]',
  36: 'h-[16px] w-[16px]',
  40: 'h-[18px] w-[18px]',
  44: 'h-[19px] w-[19px]',
};

/**
 * State colours of the bar's glyphs (the buttons keep no coloured fill, only Leave is red): the
 * colour says "this is on"; the glyph changes too, so colour is never the only signal.
 */
const FLOATING_ICON_TONE = {
  red: 'text-rose-400 stroke-rose-400',
  green: 'text-emerald-400 stroke-emerald-400',
  yellow: 'text-yellow-300 stroke-yellow-300',
  orange: 'text-orange-400 stroke-orange-400',
  accent:
    'text-[color:color-mix(in_srgb,var(--space-accent,var(--color-accent-9,#4a65d8))_65%,white)] stroke-[color:color-mix(in_srgb,var(--space-accent,var(--color-accent-9,#4a65d8))_65%,white)]',
} as const;

const DEFAULT_FLOATING_LAYOUT: CallFloatingControlsLayout = {
  orientation: 'horizontal',
  buttonPx: 36,
  popoverSide: 'top',
  availablePx: Number.POSITIVE_INFINITY,
};

type HumanChatPanelInCallControlsProps = {
  callState: SpaceGroupCallState;
  isMicrophoneMuted: boolean;
  isLocalVideoMuted: boolean;
  isScreensharing: boolean;
  remoteScreenshareActive?: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onStartScreenshare: () => void;
  onStopScreenshare: () => void;
  voiceProcessingPreset: 'standard' | 'voice_isolation' | 'music';
  onVoiceProcessingPresetChange: (
    preset: 'standard' | 'voice_isolation' | 'music',
  ) => void;
  /** #2563: background effect on the local camera; no control when absent or unsupported. */
  backgroundEffect?: CallBackgroundEffectControl | null;
  /** #2789: camera choice; listed in the Settings and More menus when present. */
  cameraDevice?: CallCameraDeviceControl | null;
  /** #2797: microphone choice; listed in the Settings and More menus when present. */
  microphoneDevice?: CallAudioDeviceControl | null;
  /** #2797: speaker choice; absent where the browser cannot choose the output. */
  speakerDevice?: CallAudioDeviceControl | null;
  /** Which audio constraints the local device/browser can't actually apply (detected via `getCapabilities()` at join). */
  unsupportedVoiceProcessingConstraints?: {
    autoGainControl: boolean;
    echoCancellation: boolean;
    noiseSuppression: boolean;
  } | null;
  captureMode: SpaceGroupCallCaptureMode;
  capturePreference: Exclude<SpaceGroupCallCaptureMode, 'none'>;
  capturePreferenceSelected: boolean;
  onCapturePreferenceChange: (
    mode: Exclude<SpaceGroupCallCaptureMode, 'none'>,
  ) => void;
  onStartCapture: (mode?: Exclude<SpaceGroupCallCaptureMode, 'none'>) => void;
  onPauseCapture: () => void;
  onResumeCapture: () => void;
  onStopCapture: () => void;
  recordingStatus: SpaceGroupCallRecordingStatus;
  recordingError: string | null;
  recordingWarning?: CallRecordingCaptureWarning | null;
  canRetryRecordingUpload?: boolean;
  onRetryRecordingUpload?: () => void;
  /**
   * The recording and transcript menu is offered. Default true; false leaves
   * the menu out of the bar, the drawer and More.
   */
  captureAvailable?: boolean;
  onLeave: () => void;
  /** #2456: reconnect this tab's own session with a fresh identity — same "Refresh call"
   * mechanism used to rejoin from a different tab, now also offered on the tab that already
   * holds the live session. Only rendered in `leave_only` mode, next to the hangup button. */
  onRefresh?: () => void;
  /**
   * `inBanner`: the sidebar banner row. `floating`: the translucent bar of the call surface
   * (dock, large views, PiP, phone, own-share panel), laid out by `floating`.
   */
  variant?: 'inBanner' | 'floating';
  floating?: CallFloatingControlsLayout;
  /** Leave-only mode for in-chat convenience controls. */
  controlsMode?: 'full' | 'leave_only' | 'screenshare_essential';
  canSendCallReactions?: boolean;
  localHandRaised?: boolean;
  localAway?: boolean;
  /** The own mood while it runs. */
  localMood?: CallMood | null;
  /** The own emoji sends are at their limit for a moment. */
  localEmojiCapped?: boolean;
  onSendReaction?: (emoji: string) => void | Promise<void>;
  onSendMood?: (mood: CallMood) => void | Promise<void>;
  onToggleRaiseHand?: () => void | Promise<void>;
  onToggleAway?: () => void;
  /** Sidebar leave-only chrome on mobile still exposes reactions (WCUX-REACT-4). */
  includeReactionsWhenLeaveOnly?: boolean;
};

/**
 * Mute, camera, screen share, and leave — shared by {@link HumanChatPanelCallBanner}
 * and the full-view dialog (§3.4.4).
 */
export function HumanChatPanelInCallControls({
  callState,
  isMicrophoneMuted,
  isLocalVideoMuted,
  isScreensharing,
  remoteScreenshareActive = false,
  onToggleMic,
  onToggleCamera,
  onStartScreenshare,
  onStopScreenshare,
  voiceProcessingPreset,
  onVoiceProcessingPresetChange,
  backgroundEffect = null,
  cameraDevice = null,
  microphoneDevice = null,
  speakerDevice = null,
  unsupportedVoiceProcessingConstraints = null,
  captureMode,
  capturePreference,
  capturePreferenceSelected,
  onCapturePreferenceChange,
  onStartCapture,
  onPauseCapture,
  onResumeCapture,
  onStopCapture,
  recordingStatus,
  recordingError,
  recordingWarning = null,
  canRetryRecordingUpload = false,
  onRetryRecordingUpload,
  captureAvailable = true,
  onLeave,
  onRefresh,
  variant = 'inBanner',
  floating: floatingProp,
  controlsMode = 'full',
  canSendCallReactions = false,
  localHandRaised = false,
  localAway = false,
  localMood = null,
  localEmojiCapped = false,
  onSendReaction,
  onSendMood,
  onToggleRaiseHand,
  onToggleAway,
  includeReactionsWhenLeaveOnly = false,
}: HumanChatPanelInCallControlsProps) {
  const t = useTranslations('HumanChatPanel');
  const isMobile = useIsMobile() ?? false;
  const prefersCoarsePointer = usePrefersCoarsePointer() ?? false;
  const isTouchToolbar = isMobile || prefersCoarsePointer;
  const bannerCircleSize = isTouchToolbar ? 'h-11 w-11' : 'h-8 w-8';
  const showAdvancedCallControls = !isMobile;
  /** The recording menu: with the other set-up controls, where capture is offered. */
  const showCaptureControls = showAdvancedCallControls && captureAvailable;
  const { controlsDisabled } = getCallControlsPhase(callState);
  /** The floating bar of the call surface; `isFull` keeps its older name: light glyphs on dark glass. */
  const isFull = variant === 'floating';
  const floating = floatingProp ?? DEFAULT_FLOATING_LAYOUT;
  const isVertical = isFull && floating.orientation === 'vertical';
  /** Menus fixed to the Document PiP window, stop-capture confirmation inline. */
  const isPipDensity = isFull && Boolean(floating.pip);
  const popoverSide: CallToolbarPopoverSide = isFull
    ? floating.popoverSide
    : 'top';
  const menuPosition = (
    align: 'start' | 'center' | 'end' = 'end',
    side: CallToolbarPopoverSide = popoverSide,
  ) =>
    callToolbarPopoverPositionClass({
      side,
      align,
      pip: isPipDensity,
    });
  const [isAudioMenuOpen, setIsAudioMenuOpen] = useState(false);
  const audioMenuRef = useRef<HTMLDivElement | null>(null);
  const [isCaptureMenuOpen, setIsCaptureMenuOpen] = useState(false);
  const captureMenuRef = useRef<HTMLDivElement | null>(null);
  const [isReactMenuOpen, setIsReactMenuOpen] = useState(false);
  /** Overflow: what does not fit the bar (record, settings, background, reactions), or devices on a phone. */
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [moreMenuView, setMoreMenuView] = useState<
    | 'root'
    | 'capture'
    | 'audio'
    | 'effects'
    | 'camera'
    | 'microphone'
    | 'speaker'
  >('root');
  /** #2789: the Settings menu (former mic setup) lists Camera and Voice setup. */
  const [settingsMenuView, setSettingsMenuView] = useState<
    'root' | 'audio' | 'camera' | 'microphone' | 'speaker'
  >('root');
  const cameraName = useCallCameraName();
  const audioDeviceName = useCallAudioDeviceName();
  const [isEffectsMenuOpen, setIsEffectsMenuOpen] = useState(false);
  const effectsMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const moreTriggerRef = useRef<HTMLButtonElement | null>(null);
  /** The reaction picker was opened from More's "Reactions" item (it has no trigger of its own). */
  const reactsFromMoreRef = useRef(false);
  const reactMenuContentRef = useRef<HTMLDivElement | null>(null);
  const reactMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [stopConfirmStep, setStopConfirmStep] = useState<
    'none' | 'recording' | 'transcript'
  >('none');
  const stopConfirmCancelRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (stopConfirmStep !== 'none') {
      stopConfirmCancelRef.current?.focus();
    }
  }, [stopConfirmStep]);
  const floatingSize = FLOATING_BUTTON_SIZE[floating.buttonPx];
  const fullViewIcon = cn(
    FLOATING_ICON_SIZE[floating.buttonPx],
    'text-white stroke-white',
  );
  /**
   * Floating bar buttons: round glyphs on the bar's dark glass, no own fill until hovered.
   * Sidebar banner: the light circular toolbar.
   */
  const floatingBtn = cn(
    floatingSize,
    'box-border inline-flex shrink-0 items-center justify-center gap-0.5 rounded-full border border-transparent p-0 text-white transition-colors hover:bg-white/12 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-50 aria-expanded:bg-white/16 motion-reduce:transition-none',
  );
  const baseBtn = isFull
    ? floatingBtn
    : cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border border-border/60 bg-background/95 text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline focus-visible:ring-2 focus-visible:ring-ring',
        bannerCircleSize,
      );
  const neutralBtn = isFull
    ? baseBtn
    : cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border border-border/60 bg-background text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline focus-visible:ring-2 focus-visible:ring-ring',
        bannerCircleSize,
      );
  const leaveIcon = isFull ? fullViewIcon : 'h-4 w-4';
  /**
   * End call — classic “hang up” red (explicit red-600/700, not `destructive` token
   * which can read as salmon in dark UIs on video chrome).
   */
  const leaveBtn = isFull
    ? cn(
        floatingSize,
        'box-border inline-flex shrink-0 items-center justify-center rounded-full border border-red-400/30 bg-red-600 p-0 text-white transition-colors hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:opacity-50 motion-reduce:transition-none',
      )
    : cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border border-red-800/30 bg-red-600 text-white shadow-sm transition-colors hover:bg-red-700 focus-visible:outline focus-visible:ring-2 focus-visible:ring-red-500/40',
        bannerCircleSize,
      );
  /** #2456: same round footprint as `leaveBtn`, neutral (not red) — a reconnect action, not a
   * destructive one. */
  const refreshBtn = cn(
    'inline-flex shrink-0 items-center justify-center rounded-full border border-border/60 bg-background text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline focus-visible:ring-2 focus-visible:ring-ring',
    bannerCircleSize,
  );
  /** Off states read as off at a glance: a filled muted red on the bar, a tinted one in the banner. */
  const micMutedBtn = isFull
    ? baseBtn
    : cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border border-destructive/30 bg-destructive/12 text-destructive shadow-sm hover:bg-destructive/20',
        bannerCircleSize,
      );
  const shareActiveBtn = isFull
    ? baseBtn
    : cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border border-emerald-500/55 bg-emerald-600/90 text-white shadow-sm ring-2 ring-emerald-500/25 transition-colors hover:bg-emerald-500/90',
        bannerCircleSize,
      );
  /** Share is neutral until local screenshare is active; green matches “presenting” state. */
  const shareIdleBtn = neutralBtn;
  const camOffBtn = micMutedBtn;
  const icon = isFull ? fullViewIcon : 'h-4 w-4';
  /** A glyph in a state colour on the bar; the banner keeps its filled buttons and plain glyphs. */
  const toneIcon = (tone: keyof typeof FLOATING_ICON_TONE) =>
    isFull
      ? cn(FLOATING_ICON_SIZE[floating.buttonPx], FLOATING_ICON_TONE[tone])
      : icon;
  /** Production in-banner toolbar uses lighter Lucide strokes than full-view chrome. */
  const lucideStroke = isFull ? 2 : 1.75;
  const menuChevronClass = (menuOpen: boolean) =>
    cn(
      isFull ? 'h-3 w-3 text-white' : 'h-3.5 w-3.5',
      'shrink-0 opacity-70 transition-transform duration-200 motion-reduce:transition-none',
      menuOpen && 'rotate-180',
    );
  /** The chevron points where the menu opens (above, below or beside the bar). */
  const MenuChevron =
    popoverSide === 'bottom'
      ? ChevronDown
      : popoverSide === 'left'
      ? ChevronLeft
      : popoverSide === 'right'
      ? ChevronRight
      : ChevronUp;
  /** Icon + chevron menus — same circular footprint as the reactions trigger. */
  const toolbarMenuTriggerBtn = isFull
    ? floatingBtn
    : cn(
        'inline-flex shrink-0 items-center justify-center gap-0.5 rounded-full border border-border/60 bg-background text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline focus-visible:ring-2 focus-visible:ring-ring',
        isTouchToolbar ? 'h-11 w-11 px-0' : 'h-8 w-8 px-0',
      );
  const audioSettingsBtn = toolbarMenuTriggerBtn;
  /** Own share: mic, camera, share and Leave stay; record, settings and background go to More (#2707). */
  const screenshareEssentialToolbar = controlsMode === 'screenshare_essential';
  const leaveOnly = controlsMode === 'leave_only';
  /**
   * The bar of the call surface: mic, camera, Leave, share and reactions, always the same; the
   * set-up controls (background, recording, settings, layout, receive quality) live in the
   * settings drawer on the right edge. Without a drawer host (own-share panel) the old bar with
   * More stays.
   */
  const drawerHost = floating.drawerHost ?? null;
  const drawerMode =
    isFull && !leaveOnly && !screenshareEssentialToolbar && drawerHost !== null;
  /** Menus of the drawer open to the left, into the call; the bar's menus away from its edge. */
  const toolsSide: CallToolbarPopoverSide = drawerMode ? 'left' : popoverSide;
  const toolbarButtonGap = 'gap-1.5 sm:gap-2';
  const captureActive = captureMode !== 'none' && recordingStatus !== 'error';
  const capturePending =
    captureActive && recordingStatus === 'idle' && !controlsDisabled;
  const captureStatusText =
    recordingStatus === 'recording'
      ? t('callCaptureStatusCapturing')
      : recordingStatus === 'paused'
      ? t('callCaptureStatusPaused')
      : recordingStatus === 'uploading'
      ? t('callCaptureStatusSaving')
      : recordingStatus === 'error'
      ? t('callCaptureStatusError')
      : capturePending
      ? t('callCaptureStatusStarting')
      : t('callCaptureStatusIdle');
  const captureIconClass = isFull ? fullViewIcon : 'h-4 w-4';
  const captureIdleIconClass = cn(
    captureIconClass,
    isFull
      ? 'fill-none stroke-white/80 text-white/80'
      : 'fill-none stroke-muted-foreground text-muted-foreground',
  );
  const captureLive = captureActive;
  const capturePaused = recordingStatus === 'paused';
  const captureMenuActive = captureActive;
  const capturePulsing = recordingStatus === 'recording';
  /** Show during join so the toolbar does not reflow when the Matrix anchor arrives. */
  const callReactionsToolbarVisible =
    (callState === 'connecting' ||
      callState === 'connected' ||
      callState === 'awaiting_media' ||
      callState === 'initializing') &&
    Boolean(onSendReaction && onToggleRaiseHand) &&
    (!leaveOnly || includeReactionsWhenLeaveOnly);
  const reactionsSendReady = canSendCallReactions;
  const captureSettingsBtn = cn(
    audioSettingsBtn,
    captureLive && !isFull && 'border-rose-500/45 bg-rose-500/10 text-rose-600',
  );
  const renderCaptureOnAirIcon = (
    <span
      className={cn(
        'relative inline-flex items-center justify-center',
        isFull ? 'h-[18px] w-[18px]' : 'h-4 w-4',
      )}
      aria-hidden
    >
      {capturePulsing || capturePending ? (
        <span
          className={cn(
            'absolute rounded-full animate-ping opacity-70 motion-reduce:animate-none',
            isFull ? 'h-2.5 w-2.5 bg-orange-400' : 'h-2 w-2 bg-rose-600',
          )}
        />
      ) : null}
      <Circle
        className={cn(
          'fill-none',
          isFull
            ? 'h-[18px] w-[18px] stroke-orange-400 text-orange-400'
            : 'h-4 w-4 stroke-rose-600 text-rose-600',
        )}
      />
      <span
        className={cn(
          'absolute rounded-full',
          isFull ? 'h-2.5 w-2.5 bg-orange-400' : 'h-2 w-2 bg-rose-600',
          capturePulsing && 'animate-pulse motion-reduce:animate-none',
        )}
      />
    </span>
  );

  /** The share quality picker shows itself only with a remote share's options; count it then. */
  const shareQualityPicker = useShareQualityPicker();
  const shareQualityVisible = Boolean(
    shareQualityPicker && shareQualityPicker.options.length >= 2,
  );
  const backgroundEffectAvailable = Boolean(backgroundEffect?.supported);
  const showBackgroundEffectControl =
    (showAdvancedCallControls || drawerMode) && backgroundEffectAvailable;
  /** A running own share can always be stopped, also from a narrow window. */
  const showShareButtons =
    showAdvancedCallControls || screenshareEssentialToolbar || isScreensharing;
  /** Phone: a More menu holds the devices and the background (no Leave, it has a button). */
  const showCompactMoreMenu =
    !drawerMode &&
    !showAdvancedCallControls &&
    (backgroundEffectAvailable ||
      Boolean(cameraDevice || microphoneDevice || speakerDevice)) &&
    !leaveOnly;
  /** What the floating bar moves into More to fit its room (Leave never moves). */
  const {
    overflow: barOverflow,
    tight: barTight,
    wrap: barWrap,
  } = (() => {
    if (!isFull || leaveOnly) {
      return {
        overflow: new Set<CallControlsOverflowId>(),
        tight: false,
        wrap: false,
      };
    }
    if (drawerMode) {
      /** Nothing moves into More: the bar only tightens and, in a tiny window, wraps. */
      return resolveCallControlsOverflow({
        availablePx: floating.availablePx,
        buttonPx: floating.buttonPx,
        grip: Boolean(floating.gripSlot),
        groups: {
          media: 2,
          share: Math.max(
            2,
            (showShareButtons ? 1 : 0) + (callReactionsToolbarVisible ? 1 : 0),
          ),
          tools: 0,
          leave: 1,
        },
        present: new Set<CallControlsOverflowId>(),
      });
    }
    const present = new Set<CallControlsOverflowId>();
    if (showBackgroundEffectControl) present.add('background');
    if (showCaptureControls) present.add('record');
    if (showAdvancedCallControls) present.add('settings');
    if (callReactionsToolbarVisible) present.add('react');
    const forced = new Set<CallControlsOverflowId>(
      screenshareEssentialToolbar ? ['background', 'record', 'settings'] : [],
    );
    return resolveCallControlsOverflow({
      availablePx: floating.availablePx,
      buttonPx: floating.buttonPx,
      grip: Boolean(floating.gripSlot),
      groups: {
        media: 2 + (present.has('background') ? 1 : 0),
        share:
          (showShareButtons ? 1 : 0) +
          (showShareButtons && shareQualityVisible ? 1 : 0) +
          (present.has('react') ? 1 : 0) +
          (floating.layoutSlot ? 1 : 0),
        tools:
          (present.has('record') ? 1 : 0) + (present.has('settings') ? 1 : 0),
        leave: 1,
      },
      present,
      forced,
      moreAlways: showCompactMoreMenu,
    });
  })();
  const showMoreMenu = isFull
    ? barOverflow.size > 0 || showCompactMoreMenu
    : showCompactMoreMenu || screenshareEssentialToolbar;
  /** More lists what the bar left out; in the banner (phone) the devices and the background. */
  const moreShowsCapture = isFull
    ? showCaptureControls && barOverflow.has('record')
    : showCaptureControls;
  const moreShowsVoice = isFull
    ? showAdvancedCallControls && barOverflow.has('settings')
    : showAdvancedCallControls;
  const moreShowsDevices = isFull
    ? !showAdvancedCallControls || barOverflow.has('settings')
    : true;
  const moreShowsBackground =
    backgroundEffectAvailable &&
    (isFull
      ? !showAdvancedCallControls || barOverflow.has('background')
      : true);
  const moreShowsRaiseHand = isFull && barOverflow.has('react');

  /**
   * A button that moves into More takes its open menu with it: close the standalone menu (and
   * with it an inline PiP stop confirmation) so it does not come back open when room returns.
   * A resize that keeps the button in the bar changes nothing.
   */
  const recordInMore = barOverflow.has('record');
  const settingsInMore = barOverflow.has('settings');
  const backgroundInMore = barOverflow.has('background');
  const reactInMore = barOverflow.has('react');
  useEffect(() => {
    if (!recordInMore) return;
    setIsCaptureMenuOpen(false);
    if (isPipDensity) setStopConfirmStep('none');
  }, [recordInMore, isPipDensity]);
  useEffect(() => {
    if (settingsInMore) setIsAudioMenuOpen(false);
  }, [settingsInMore]);
  useEffect(() => {
    if (backgroundInMore) setIsEffectsMenuOpen(false);
  }, [backgroundInMore]);
  /** The bar's react menu does not jump to More's picker when the button moves there. */
  useEffect(() => {
    if (reactInMore) setIsReactMenuOpen(false);
  }, [reactInMore]);
  const moreShowsLeave = !isFull && screenshareEssentialToolbar;

  const closeOtherToolbarMenus = useCallback(
    (except?: 'audio' | 'capture' | 'react' | 'more' | 'effects') => {
      if (except !== 'more') setIsMoreMenuOpen(false);
      if (except !== 'effects') setIsEffectsMenuOpen(false);
      if (except !== 'audio') setIsAudioMenuOpen(false);
      if (except !== 'capture') setIsCaptureMenuOpen(false);
      if (except !== 'react') setIsReactMenuOpen(false);
    },
    [],
  );

  const handleReactMenuOpenChange = useCallback(
    (next: boolean) => {
      if (next) {
        closeOtherToolbarMenus('react');
      }
      setIsReactMenuOpen(next);
    },
    [closeOtherToolbarMenus],
  );

  const callReactPopoverProps = {
    open: isReactMenuOpen,
    onOpenChange: handleReactMenuOpenChange,
    menuContentRef: reactMenuContentRef,
    triggerRef: reactMenuTriggerRef,
    reactionsSendReady,
    localHandRaised,
    localAway,
    localMood,
    localEmojiCapped,
    onSendReaction: (emoji: string) => {
      void onSendReaction?.(emoji);
    },
    onSendMood: (mood: CallMood) => {
      void onSendMood?.(mood);
    },
    onToggleRaiseHand: () => {
      void onToggleRaiseHand?.();
    },
    onToggleAway,
    variant,
    buttonPx: isFull ? floating.buttonPx : undefined,
    popoverSide,
    pip: isPipDensity,
    iconStrokeWidth: lucideStroke,
  };

  /**
   * The document the toolbar lives in: the page, or the Document PiP window once the dock host
   * moved there (events of that window never reach the opener's `window`).
   */
  const toolbarRootRef = useRef<HTMLDivElement | null>(null);
  const [toolbarDocument, setToolbarDocument] = useState<Document | null>(null);
  useLayoutEffect(() => {
    const doc = toolbarRootRef.current?.ownerDocument ?? null;
    setToolbarDocument((prev) => (prev === doc ? prev : doc));
  });
  const toolbarEventTarget: Document | Window | null =
    toolbarDocument?.defaultView ?? toolbarDocument;

  /** Settings drawer: starts open in the large views, closed in small windows; remembered. */
  const drawerCompact = Boolean(floating.compact);
  const [drawerOpen, setDrawerOpen] = useState(() =>
    readCallSettingsDrawerOpen(drawerCompact),
  );
  useEffect(() => {
    setDrawerOpen(readCallSettingsDrawerOpen(drawerCompact));
  }, [drawerCompact]);
  const toggleDrawer = () => {
    const next = !drawerOpen;
    persistCallSettingsDrawerOpen(drawerCompact, next);
    setDrawerOpen(next);
  };
  /** A drawer that slides away takes its open menus with it. */
  useEffect(() => {
    if (drawerOpen || !drawerMode) return;
    setIsAudioMenuOpen(false);
    setIsCaptureMenuOpen(false);
    setIsEffectsMenuOpen(false);
  }, [drawerOpen, drawerMode]);

  /**
   * One menu at a time: the bar's menus close each other through `closeOtherToolbarMenus`; the
   * layout picker and the receive-quality picker are separate components, so they and the bar
   * tell each other through `call-menu-exclusive.ts`.
   */
  const anyBarMenuOpen =
    isAudioMenuOpen ||
    isCaptureMenuOpen ||
    isReactMenuOpen ||
    isMoreMenuOpen ||
    isEffectsMenuOpen;
  useEffect(() => {
    if (anyBarMenuOpen) announceCallMenuOpen('controls');
  }, [anyBarMenuOpen]);
  useEffect(
    () => onOtherCallMenuOpen('controls', () => closeOtherToolbarMenus()),
    [closeOtherToolbarMenus],
  );

  useEffect(() => {
    if (!toolbarEventTarget) return;
    const onPointerDown = (event: Event) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (!audioMenuRef.current?.contains(target)) {
        setIsAudioMenuOpen(false);
      }
      if (!captureMenuRef.current?.contains(target)) {
        setIsCaptureMenuOpen(false);
      }
      if (!moreMenuRef.current?.contains(target)) {
        setIsMoreMenuOpen(false);
      }
      if (!effectsMenuRef.current?.contains(target)) {
        setIsEffectsMenuOpen(false);
      }
      if (
        !reactMenuContentRef.current?.contains(target) &&
        !reactMenuTriggerRef.current?.contains(target)
      ) {
        setIsReactMenuOpen(false);
      }
    };
    /**
     * Capture phase: the bar stops `pointerdown` from bubbling, so a press on the layout picker
     * or another separate menu would never reach this listener.
     */
    toolbarEventTarget.addEventListener('pointerdown', onPointerDown, true);
    return () =>
      toolbarEventTarget.removeEventListener(
        'pointerdown',
        onPointerDown,
        true,
      );
  }, [toolbarEventTarget]);

  useEffect(() => {
    if (
      !toolbarEventTarget ||
      (!isAudioMenuOpen &&
        !isCaptureMenuOpen &&
        !isReactMenuOpen &&
        !isMoreMenuOpen &&
        !isEffectsMenuOpen)
    )
      return;
    const onKeyDown = (event: Event) => {
      if ((event as KeyboardEvent).key === 'Escape') {
        setIsMoreMenuOpen(false);
        setIsEffectsMenuOpen(false);
        setIsAudioMenuOpen(false);
        setIsCaptureMenuOpen(false);
        setIsReactMenuOpen(false);
      }
    };
    toolbarEventTarget.addEventListener('keydown', onKeyDown);
    return () => toolbarEventTarget.removeEventListener('keydown', onKeyDown);
  }, [
    toolbarEventTarget,
    isAudioMenuOpen,
    isCaptureMenuOpen,
    isReactMenuOpen,
    isMoreMenuOpen,
    isEffectsMenuOpen,
  ]);

  /**
   * In PiP, stop-capture confirmation renders inline inside this same menu
   * (see below) instead of the page-level AlertDialog — Radix's dialog
   * portal always mounts into the main window's `document.body`, so in the
   * PiP window it would silently confirm on a page the user isn't looking
   * at. Closing the menu any other way (outside click, Escape) should still
   * discard an in-progress confirm instead of leaving it stale for next open.
   */
  useEffect(() => {
    if (isPipDensity && !isCaptureMenuOpen && !isMoreMenuOpen) {
      setStopConfirmStep('none');
    }
  }, [isCaptureMenuOpen, isMoreMenuOpen, isPipDensity]);

  useEffect(() => {
    if (!isMoreMenuOpen) setMoreMenuView('root');
  }, [isMoreMenuOpen]);

  /**
   * A resize that removes More (the bar fits again) closes it too, so its submenu and a pending
   * stop confirmation do not come back when More reappears.
   */
  useEffect(() => {
    if (!showMoreMenu && isMoreMenuOpen) setIsMoreMenuOpen(false);
  }, [showMoreMenu, isMoreMenuOpen]);

  /**
   * The reaction picker opened from More: the More item that had focus is gone, so focus moves to
   * the picker's first action (or the panel); when the picker closes, focus goes back to More.
   */
  useEffect(() => {
    if (!reactsFromMoreRef.current) return;
    if (isReactMenuOpen) {
      const panel = reactMenuContentRef.current;
      if (!panel) return;
      const first = panel.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (first) {
        first.focus();
      } else {
        if (!panel.hasAttribute('tabindex')) panel.tabIndex = -1;
        panel.focus();
      }
      return;
    }
    reactsFromMoreRef.current = false;
    const active = moreTriggerRef.current?.ownerDocument.activeElement;
    const lost =
      !active ||
      active === active.ownerDocument.body ||
      !active.isConnected ||
      Boolean(reactMenuContentRef.current?.contains(active));
    if (lost) moreTriggerRef.current?.focus();
  }, [isReactMenuOpen]);

  useEffect(() => {
    if (!isAudioMenuOpen) setSettingsMenuView('root');
  }, [isAudioMenuOpen]);

  /** #2789: refresh the camera list whenever a camera list is on screen. */
  const cameraMenuVisible =
    (isAudioMenuOpen && settingsMenuView === 'camera') ||
    (isMoreMenuOpen && moreMenuView === 'camera');
  const onCameraMenuOpen = cameraDevice?.onMenuOpen;
  useEffect(() => {
    if (cameraMenuVisible) onCameraMenuOpen?.();
  }, [cameraMenuVisible, onCameraMenuOpen]);

  /** #2797: refresh the microphone list whenever it is on screen. */
  const microphoneMenuVisible =
    (isAudioMenuOpen && settingsMenuView === 'microphone') ||
    (isMoreMenuOpen && moreMenuView === 'microphone');
  const onMicrophoneMenuOpen = microphoneDevice?.onMenuOpen;
  useEffect(() => {
    if (microphoneMenuVisible) onMicrophoneMenuOpen?.();
  }, [microphoneMenuVisible, onMicrophoneMenuOpen]);
  const speakerMenuVisible =
    (isAudioMenuOpen && settingsMenuView === 'speaker') ||
    (isMoreMenuOpen && moreMenuView === 'speaker');
  const onSpeakerMenuOpen = speakerDevice?.onMenuOpen;
  useEffect(() => {
    if (speakerMenuVisible) onSpeakerMenuOpen?.();
  }, [speakerMenuVisible, onSpeakerMenuOpen]);

  const selectVoicePreset = (
    preset: 'standard' | 'voice_isolation' | 'music',
  ) => {
    onVoiceProcessingPresetChange(preset);
    setIsAudioMenuOpen(false);
    setIsMoreMenuOpen(false);
  };
  const isVoiceIsolationUnsupported = Boolean(
    unsupportedVoiceProcessingConstraints?.noiseSuppression,
  );
  const isMusicPresetUnsupported = Boolean(
    unsupportedVoiceProcessingConstraints?.autoGainControl,
  );
  const selectCapturePreference = (
    mode: Exclude<SpaceGroupCallCaptureMode, 'none'>,
  ) => {
    onCapturePreferenceChange(mode);
    if (captureMode === 'none') {
      onStartCapture(mode);
    }
    setIsCaptureMenuOpen(false);
    setIsMoreMenuOpen(false);
  };
  const captureStopLabel = t('callCaptureStop');
  const recordingWarningMessage = (() => {
    if (!recordingWarning) return null;
    switch (recordingWarning.code) {
      case 'duration_warn':
        return t('callCaptureLimitDurationWarn', {
          minutes: recordingWarning.remainingMinutes,
        });
      case 'duration_critical':
        return t('callCaptureLimitDurationCritical', {
          minutes: recordingWarning.remainingMinutes,
        });
      case 'size_warn':
        return t('callCaptureLimitSizeWarn', {
          sizeMb: recordingWarning.remainingSizeMb,
        });
      case 'size_critical':
        return t('callCaptureLimitSizeCritical', {
          sizeMb: recordingWarning.remainingSizeMb,
        });
      default:
        return null;
    }
  })();
  const captureStopReady = captureActive && recordingStatus !== 'uploading';
  const capturePauseReady =
    recordingStatus === 'recording' || recordingStatus === 'paused';
  const requestStopCapture = () => {
    if (!captureStopReady) return;
    /** PiP shows the confirmation inline in this menu, so keep it open. */
    if (!isPipDensity) {
      setIsCaptureMenuOpen(false);
      setIsMoreMenuOpen(false);
    }
    if (captureMode === 'recording_with_transcript') {
      setStopConfirmStep('recording');
      return;
    }
    setStopConfirmStep('transcript');
  };
  const confirmStopCapture = () => {
    setStopConfirmStep('none');
    setIsCaptureMenuOpen(false);
    setIsMoreMenuOpen(false);
    onStopCapture();
  };
  const captureModeLabel = !captureActive
    ? t('callCaptureStatusIdle')
    : capturePending
    ? t('callCaptureStatusStarting')
    : captureMode === 'transcript_only'
    ? t('callCaptureModeTranscriptOnly')
    : t('callCaptureModeRecordingWithTranscript');

  const moreMenuItemClass = callMenuRowClass({
    dark: isFull,
    className: 'disabled:opacity-50',
  });
  /** Overflow menu sub-views show their back arrow inline with the section heading. */
  const moreMenuBackButton =
    isMoreMenuOpen && moreMenuView !== 'root' ? (
      <button
        type="button"
        onClick={() => setMoreMenuView('root')}
        aria-label={t('callControlsMoreBack')}
        title={t('callControlsMoreBack')}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-muted/80"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
    ) : null;
  /** Settings menu sub-views: the same inline back arrow, back to the Settings list. */
  const settingsMenuBackButton =
    isAudioMenuOpen && settingsMenuView !== 'root' ? (
      <button
        type="button"
        onClick={() => setSettingsMenuView('root')}
        aria-label={t('callControlsMoreBack')}
        title={t('callControlsMoreBack')}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-muted/80"
      >
        <ChevronLeft className="h-4 w-4" />
      </button>
    ) : null;
  const renderAudioMenuBody = (backButton: ReactNode) => (
    <>
      <div className="flex items-center gap-1">
        {backButton}
        <p
          className={cn(
            'py-1.5 text-sm font-semibold',
            backButton ? 'pr-2' : 'px-2',
          )}
        >
          {t('callVoiceProcessingLabel')}
        </p>
      </div>
      <div className="-mx-0 my-1 h-px bg-neutral-6" />
      <button
        type="button"
        role="menuitemradio"
        aria-checked={voiceProcessingPreset === 'standard'}
        onClick={() => selectVoicePreset('standard')}
        className={callMenuRowClass({
          selected: voiceProcessingPreset === 'standard',
          dark: isFull,
        })}
      >
        <span className="inline-flex items-center gap-2">
          <AudioLines className="h-4 w-4" />
          {t('callVoiceProcessingStandard')}
        </span>
      </button>
      <button
        type="button"
        role="menuitemradio"
        aria-checked={voiceProcessingPreset === 'voice_isolation'}
        disabled={isVoiceIsolationUnsupported}
        onClick={() => selectVoicePreset('voice_isolation')}
        className={callMenuRowClass({
          selected: voiceProcessingPreset === 'voice_isolation',
          dark: isFull,
          className:
            'flex-col items-stretch justify-start gap-0.5 disabled:opacity-50 disabled:hover:bg-transparent',
        })}
      >
        <span className="flex w-full items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <MicVocal className="h-4 w-4" />
            {t('callVoiceProcessingIsolation')}
          </span>
        </span>
        {isVoiceIsolationUnsupported ? (
          <span
            className={cn(
              'text-[11px] leading-snug',
              isFull ? 'text-zinc-400' : 'text-muted-foreground',
            )}
          >
            {t('callVoiceProcessingNoiseSuppressionUnsupported')}
          </span>
        ) : null}
      </button>
      <button
        type="button"
        role="menuitemradio"
        aria-checked={voiceProcessingPreset === 'music'}
        disabled={isMusicPresetUnsupported}
        onClick={() => selectVoicePreset('music')}
        className={callMenuRowClass({
          selected: voiceProcessingPreset === 'music',
          dark: isFull,
          className:
            'flex-col items-stretch justify-start gap-0.5 disabled:opacity-50 disabled:hover:bg-transparent',
        })}
      >
        <span className="flex w-full items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <Music2 className="h-4 w-4" />
            {t('callVoiceProcessingMusic')}
          </span>
        </span>
        {isMusicPresetUnsupported ? (
          <span
            className={cn(
              'text-[11px] leading-snug',
              isFull ? 'text-zinc-400' : 'text-muted-foreground',
            )}
          >
            {t('callVoiceProcessingAutoGainUnsupported')}
          </span>
        ) : null}
      </button>
    </>
  );
  const captureMenuBody = (
    <>
      <div className="flex items-center gap-1">
        {moreMenuBackButton}
        <p
          className={cn(
            'py-1.5 text-sm font-semibold',
            moreMenuBackButton ? 'pr-2' : 'px-2',
          )}
        >
          {t('callCaptureLabel')}
        </p>
      </div>
      <div className="-mx-0 my-1 h-px bg-neutral-6" />
      {isPipDensity && stopConfirmStep !== 'none' ? (
        <div
          role="alertdialog"
          aria-labelledby="call-pip-stop-confirm-title"
          aria-describedby="call-pip-stop-confirm-desc"
          className="space-y-2 px-2 py-1.5"
        >
          <p
            id="call-pip-stop-confirm-title"
            className="text-xs font-medium leading-snug"
          >
            {stopConfirmStep === 'recording'
              ? t('callCaptureConfirmStopRecordingTitle')
              : t('callCaptureConfirmStopTranscriptTitle')}
          </p>
          <p
            id="call-pip-stop-confirm-desc"
            className="text-[11px] leading-snug text-muted-foreground"
          >
            {stopConfirmStep === 'recording'
              ? t('callCaptureConfirmStopRecording')
              : t('callCaptureConfirmStopTranscript')}
          </p>
          <div className="flex gap-1.5 pt-1">
            <button
              ref={stopConfirmCancelRef}
              type="button"
              onClick={() => setStopConfirmStep('none')}
              className="flex-1 rounded-lg border px-2 py-1 text-xs font-medium transition-colors hover:bg-muted/80"
            >
              {t('callCaptureConfirmCancel')}
            </button>
            <button
              type="button"
              onClick={confirmStopCapture}
              className="flex-1 rounded-lg bg-rose-600 px-2 py-1 text-xs font-medium text-white transition-colors hover:bg-rose-700"
            >
              {stopConfirmStep === 'recording'
                ? t('callCaptureConfirmStopRecordingAction')
                : t('callCaptureConfirmStopTranscriptAction')}
            </button>
          </div>
        </div>
      ) : captureMenuActive ? (
        <>
          <button
            type="button"
            role="menuitem"
            disabled={!capturePauseReady}
            onClick={() => {
              if (!capturePauseReady) return;
              if (recordingStatus === 'paused') {
                onResumeCapture();
              } else {
                onPauseCapture();
              }
              setIsCaptureMenuOpen(false);
              setIsMoreMenuOpen(false);
            }}
            className={moreMenuItemClass}
          >
            <span className="inline-flex items-center gap-2">
              {recordingStatus === 'paused' ? (
                <Play className="h-4 w-4" />
              ) : (
                <Pause className="h-4 w-4" />
              )}
              {recordingStatus === 'paused'
                ? t('callCaptureResume')
                : t('callCapturePause')}
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!captureStopReady}
            onClick={requestStopCapture}
            className={moreMenuItemClass}
          >
            <span className="inline-flex items-center gap-2 text-rose-500">
              <Square className="h-4 w-4 fill-current" />
              {captureStopLabel}
            </span>
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            role="menuitemradio"
            aria-checked={
              capturePreferenceSelected &&
              capturePreference === 'transcript_only'
            }
            onClick={() => selectCapturePreference('transcript_only')}
            className={callMenuRowClass({
              selected:
                capturePreferenceSelected &&
                capturePreference === 'transcript_only',
              dark: isFull,
            })}
          >
            <span className="inline-flex items-center gap-2">
              <FileText className="h-4 w-4" />
              {t('callCaptureModeTranscriptOnly')}
            </span>
          </button>
          <button
            type="button"
            role="menuitemradio"
            aria-checked={
              capturePreferenceSelected &&
              capturePreference === 'recording_with_transcript'
            }
            onMouseDown={(event) => {
              /** Keep focus where it is; activation happens on click so keyboard works too. */
              event.preventDefault();
            }}
            onClick={() => selectCapturePreference('recording_with_transcript')}
            className={callMenuRowClass({
              selected:
                capturePreferenceSelected &&
                capturePreference === 'recording_with_transcript',
              dark: isFull,
            })}
          >
            <span className="inline-flex items-center gap-2">
              <Disc className="h-4 w-4 text-rose-600 fill-rose-600 stroke-rose-600" />
              {t('callCaptureModeRecordingWithTranscript')}
            </span>
          </button>
        </>
      )}
    </>
  );

  const voicePresetLabel =
    voiceProcessingPreset === 'voice_isolation'
      ? t('callVoiceProcessingIsolation')
      : voiceProcessingPreset === 'music'
      ? t('callVoiceProcessingMusic')
      : t('callVoiceProcessingStandard');
  const selectedCameraName = cameraDevice
    ? cameraName(cameraDevice.devices, cameraDevice.selectedDeviceId)
    : null;
  const selectedMicrophoneName = microphoneDevice
    ? audioDeviceName(
        'microphone',
        microphoneDevice.devices,
        microphoneDevice.selectedDeviceId,
      )
    : null;
  const selectedSpeakerName = speakerDevice
    ? audioDeviceName(
        'speaker',
        speakerDevice.devices,
        speakerDevice.selectedDeviceId,
      )
    : null;
  /** A row that opens a sub-view: icon + label, the current value and an arrow. */
  const renderSubmenuItem = (
    itemIcon: ReactNode,
    label: string,
    value: string | null,
    onOpen: () => void,
    disabled = false,
  ) => (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onOpen}
      className={moreMenuItemClass}
    >
      {/* Icon and label keep their size; a long device name is cut instead (#2826). */}
      <span className="inline-flex shrink-0 items-center gap-2">
        {itemIcon}
        <span>{label}</span>
      </span>
      <span
        className={cn(
          'inline-flex min-w-0 items-center gap-1 text-[11px]',
          isFull ? 'text-zinc-400' : 'text-muted-foreground',
        )}
      >
        {value ? (
          <span className="max-w-28 truncate" title={value}>
            {value}
          </span>
        ) : null}
        <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden />
      </span>
    </button>
  );
  const closeAllCallMenus = () => {
    setIsAudioMenuOpen(false);
    setIsMoreMenuOpen(false);
  };
  const renderCameraMenuBody = (backButton: ReactNode) =>
    cameraDevice ? (
      <CallCameraMenuBody
        control={cameraDevice}
        dark={isFull}
        backButton={backButton}
        onDone={closeAllCallMenus}
      />
    ) : null;
  const renderMicrophoneMenuBody = (backButton: ReactNode) =>
    microphoneDevice ? (
      <CallAudioDeviceMenuBody
        kind="microphone"
        control={microphoneDevice}
        dark={isFull}
        backButton={backButton}
        onDone={closeAllCallMenus}
      />
    ) : null;
  const renderSpeakerMenuBody = (backButton: ReactNode) =>
    speakerDevice ? (
      <CallAudioDeviceMenuBody
        kind="speaker"
        control={speakerDevice}
        dark={isFull}
        backButton={backButton}
        onDone={closeAllCallMenus}
      />
    ) : null;
  /** #2789/#2797: device choices next to Voice setup in the Settings menu. */
  const hasDeviceSettings = Boolean(
    cameraDevice || microphoneDevice || speakerDevice,
  );
  /**
   * #2789: Settings (former mic setup). With device controls it lists Camera, Microphone, Speaker
   * and Voice setup, each with its own sub-view; without them it opens Voice setup directly.
   */
  const settingsMenuBody = !hasDeviceSettings ? (
    renderAudioMenuBody(null)
  ) : settingsMenuView === 'camera' ? (
    renderCameraMenuBody(settingsMenuBackButton)
  ) : settingsMenuView === 'microphone' ? (
    renderMicrophoneMenuBody(settingsMenuBackButton)
  ) : settingsMenuView === 'speaker' ? (
    renderSpeakerMenuBody(settingsMenuBackButton)
  ) : settingsMenuView === 'audio' ? (
    renderAudioMenuBody(settingsMenuBackButton)
  ) : (
    <>
      <p className="px-2 py-1.5 text-sm font-semibold">
        {t('callSettingsLabel')}
      </p>
      <div className="-mx-0 my-1 h-px bg-neutral-6" />
      {cameraDevice
        ? renderSubmenuItem(
            <Camera className="h-4 w-4" />,
            t('callCameraLabel'),
            selectedCameraName,
            () => setSettingsMenuView('camera'),
          )
        : null}
      {microphoneDevice
        ? renderSubmenuItem(
            <Mic className="h-4 w-4" />,
            t('callMicrophoneLabel'),
            selectedMicrophoneName,
            () => setSettingsMenuView('microphone'),
          )
        : null}
      {speakerDevice
        ? renderSubmenuItem(
            <Volume2 className="h-4 w-4" />,
            t('callSpeakerLabel'),
            selectedSpeakerName,
            () => setSettingsMenuView('speaker'),
          )
        : null}
      {showAdvancedCallControls
        ? renderSubmenuItem(
            <SlidersHorizontal className="h-4 w-4" />,
            t('callVoiceProcessingLabel'),
            voicePresetLabel,
            () => setSettingsMenuView('audio'),
          )
        : null}
    </>
  );
  const settingsMenuLabel = hasDeviceSettings
    ? t('callSettingsLabel')
    : t('callVoiceProcessingLabel');
  const renderAudioSettingsMenu = (
    <div className="relative" ref={audioMenuRef}>
      <button
        type="button"
        className={audioSettingsBtn}
        title={settingsMenuLabel}
        aria-label={settingsMenuLabel}
        aria-haspopup="menu"
        aria-expanded={isAudioMenuOpen}
        onClick={() => {
          closeOtherToolbarMenus('audio');
          setIsAudioMenuOpen((open) => !open);
        }}
      >
        {hasDeviceSettings ? (
          <Settings className={icon} strokeWidth={lucideStroke} />
        ) : (
          <SlidersHorizontal className={icon} strokeWidth={lucideStroke} />
        )}
        {isFull ? null : (
          <MenuChevron
            className={menuChevronClass(isAudioMenuOpen)}
            aria-hidden
          />
        )}
      </button>
      {isAudioMenuOpen ? (
        <div
          role="menu"
          className={cn(
            'z-[60] max-h-[min(70vh,calc(100dvh-8rem),var(--hypha-call-dock-popover-max-h,9999px))] overflow-y-auto rounded-xl border bg-popover px-2 py-2 text-popover-foreground shadow-xl',
            /**
             * PiP: `fixed`, not `absolute` centered on the trigger — see the
             * matching comment in human-chat-panel-call-react-popover.tsx
             * (same bug, same fix: this trigger sits off-center in the
             * toolbar, so trigger-relative centering can still clip an
             * edge of the PiP window).
             */
            menuPosition('end', toolsSide),
            isPipDensity ? 'w-[calc(100dvw-1rem)] max-w-72' : 'min-w-52',
            isFull && 'border-zinc-700 bg-zinc-900 text-white',
          )}
        >
          {settingsMenuBody}
        </div>
      ) : null}
    </div>
  );
  const renderCaptureMenu = (
    <div className="relative" ref={captureMenuRef}>
      <button
        type="button"
        className={captureSettingsBtn}
        disabled={controlsDisabled}
        title={`${t(
          'callCaptureLabel',
        )}: ${captureModeLabel} - ${captureStatusText}`}
        aria-label={`${t('callCaptureLabel')}: ${captureModeLabel}`}
        aria-haspopup="menu"
        aria-expanded={isCaptureMenuOpen}
        onClick={() => {
          closeOtherToolbarMenus('capture');
          setIsCaptureMenuOpen((open) => !open);
        }}
      >
        {captureLive ? (
          capturePaused ? (
            <Pause
              className={
                isFull
                  ? toneIcon('orange')
                  : cn(captureIconClass, 'text-rose-600 dark:text-rose-400')
              }
              strokeWidth={lucideStroke}
              aria-hidden
            />
          ) : (
            renderCaptureOnAirIcon
          )
        ) : (
          <Disc className={captureIdleIconClass} />
        )}
        {isFull ? null : (
          <MenuChevron
            className={menuChevronClass(isCaptureMenuOpen)}
            aria-hidden
          />
        )}
      </button>
      {isCaptureMenuOpen ? (
        <div
          role="menu"
          onPointerDown={(event) => event.stopPropagation()}
          className={cn(
            'z-[70] max-h-[min(70vh,calc(100dvh-8rem),var(--hypha-call-dock-popover-max-h,9999px))] overflow-y-auto rounded-xl border bg-popover px-2 py-2 text-popover-foreground shadow-xl',
            menuPosition('end', toolsSide),
            isPipDensity ? 'w-[calc(100dvw-1rem)] max-w-52' : 'min-w-52',
            isFull && 'border-zinc-700 bg-zinc-900 text-white',
          )}
        >
          {captureMenuBody}
        </div>
      ) : null}
    </div>
  );
  /** Own toolbar button on wide screens; narrow screens use the More menu. */
  // Opening the Background menu (toolbar menu or More sub-view) lets the call layer draw the
  // space background and preload the images, so the tiles are real and switching is quick.
  const backgroundMenuVisible =
    isEffectsMenuOpen || (isMoreMenuOpen && moreMenuView === 'effects');
  const onBackgroundMenuOpen = backgroundEffect?.onMenuOpen;
  useEffect(() => {
    if (backgroundMenuVisible) onBackgroundMenuOpen?.();
  }, [backgroundMenuVisible, onBackgroundMenuOpen]);
  const renderEffectsMenuBody = (backButton?: ReactNode) =>
    backgroundEffect ? (
      <CallBackgroundEffectMenuBody
        control={backgroundEffect}
        isCameraOff={isLocalVideoMuted}
        dark={isFull}
        backButton={backButton}
        onDone={() => {
          setIsEffectsMenuOpen(false);
          setIsMoreMenuOpen(false);
        }}
      />
    ) : null;
  /**
   * #2563: camera background effect. Docked toolbar: in the left group after the camera (keeps
   * the groups balanced); other toolbars: with the settings menus. Layout is #2597's. `align`
   * says which edge of the trigger the popover keeps, so it opens towards the inside of the bar.
   */
  const renderEffectsMenu = (align: 'start' | 'end' = 'end') =>
    showBackgroundEffectControl && backgroundEffect ? (
      <div className="relative" ref={effectsMenuRef}>
        <button
          type="button"
          className={audioSettingsBtn}
          title={t('callBackgroundEffectLabel')}
          aria-label={t('callBackgroundEffectLabel')}
          aria-haspopup="menu"
          aria-expanded={isEffectsMenuOpen}
          onClick={() => {
            closeOtherToolbarMenus('effects');
            setIsEffectsMenuOpen((open) => !open);
          }}
        >
          <CallBackgroundEffectTriggerIcon
            control={backgroundEffect}
            iconClassName={
              backgroundEffect.effect.kind !== 'none'
                ? toneIcon('accent')
                : icon
            }
            strokeWidth={lucideStroke}
          />
          {isFull ? null : (
            <MenuChevron
              className={menuChevronClass(isEffectsMenuOpen)}
              aria-hidden
            />
          )}
        </button>
        {isEffectsMenuOpen ? (
          <div
            role="menu"
            onPointerDown={(event) => event.stopPropagation()}
            className={cn(
              'z-[60] max-h-[min(70vh,calc(100dvh-8rem),var(--hypha-call-dock-popover-max-h,9999px))] overflow-y-auto rounded-xl border bg-popover px-2 py-2 text-popover-foreground shadow-xl',
              menuPosition(align, toolsSide),
              isPipDensity
                ? 'w-[calc(100dvw-1rem)] max-w-52'
                : 'min-w-56 max-w-72',
              isFull && 'border-zinc-700 bg-zinc-900 text-white',
            )}
          >
            {renderEffectsMenuBody()}
          </div>
        ) : null}
      </div>
    ) : null;
  /**
   * Share toolbar: record, mic setup, background and leave collapse into one
   * overflow trigger so the narrow share dock / Document PiP stays small
   * but these actions stay reachable while presenting (#2707). Narrow screens
   * outside screenshare reuse it for Background only (#2563).
   */
  const renderMoreMenu = (
    <div
      className={screenshareEssentialToolbar ? undefined : 'relative'}
      ref={moreMenuRef}
    >
      <button
        ref={moreTriggerRef}
        type="button"
        className={captureSettingsBtn}
        title={t('callControlsMore')}
        aria-label={t('callControlsMore')}
        aria-haspopup="menu"
        aria-expanded={isMoreMenuOpen}
        onClick={() => {
          closeOtherToolbarMenus('more');
          setIsMoreMenuOpen((open) => !open);
        }}
      >
        {captureLive ? (
          capturePaused ? (
            <Pause
              className={
                isFull
                  ? toneIcon('orange')
                  : cn(captureIconClass, 'text-rose-600 dark:text-rose-400')
              }
              strokeWidth={lucideStroke}
              aria-hidden
            />
          ) : (
            renderCaptureOnAirIcon
          )
        ) : isFull ? (
          <Ellipsis className={icon} strokeWidth={lucideStroke} aria-hidden />
        ) : null}
        {isFull ? null : (
          <MenuChevron
            className={menuChevronClass(isMoreMenuOpen)}
            aria-hidden
          />
        )}
      </button>
      {isMoreMenuOpen ? (
        <div
          role="menu"
          onPointerDown={(event) => event.stopPropagation()}
          className={cn(
            'z-[70] max-h-[min(70vh,calc(100dvh-8rem),var(--hypha-call-dock-popover-max-h,9999px))] overflow-y-auto rounded-xl border bg-popover px-2 py-2 text-popover-foreground shadow-xl',
            isPipDensity
              ? cn(menuPosition('center'), 'w-[calc(100dvw-1rem)] max-w-72')
              : screenshareEssentialToolbar
              ? /**
                 * Relative to the whole bar, not to the button: the narrow share
                 * panel clips its overflow, and a menu hanging from the last button
                 * lost its icons on the left (#2734).
                 */
                cn(menuPosition('center'), 'w-full min-w-52 max-w-72')
              : cn(menuPosition('end'), 'min-w-52'),
            isFull && 'border-zinc-700 bg-zinc-900 text-white',
          )}
        >
          {moreMenuView === 'root' ? (
            <>
              {moreShowsRaiseHand ? (
                <button
                  type="button"
                  role="menuitem"
                  disabled={controlsDisabled}
                  data-call-more-reactions=""
                  onClick={() => {
                    reactsFromMoreRef.current = true;
                    setIsMoreMenuOpen(false);
                    handleReactMenuOpenChange(true);
                  }}
                  className={moreMenuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <Heart className="h-4 w-4" aria-hidden />
                    {t('callReactButton')}
                  </span>
                </button>
              ) : null}
              {moreShowsRaiseHand ? (
                <button
                  type="button"
                  role="menuitem"
                  disabled={controlsDisabled}
                  onClick={() => {
                    setIsMoreMenuOpen(false);
                    void onToggleRaiseHand?.();
                  }}
                  className={moreMenuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <CallStateIcon kind="attention" sizePx={16} />
                    {localHandRaised ? t('callLowerHand') : t('callRaiseHand')}
                  </span>
                </button>
              ) : null}
              {moreShowsCapture ? (
                <button
                  type="button"
                  role="menuitem"
                  disabled={controlsDisabled}
                  onClick={() => setMoreMenuView('capture')}
                  className={moreMenuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    {captureLive ? (
                      renderCaptureOnAirIcon
                    ) : (
                      <Disc className="h-4 w-4" />
                    )}
                    {t('callCaptureLabel')}
                  </span>
                </button>
              ) : null}
              {moreShowsVoice ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setMoreMenuView('audio')}
                  className={moreMenuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <SlidersHorizontal className="h-4 w-4" />
                    {t('callVoiceProcessingLabel')}
                  </span>
                </button>
              ) : null}
              {moreShowsDevices && cameraDevice
                ? renderSubmenuItem(
                    <Camera className="h-4 w-4" />,
                    t('callCameraLabel'),
                    selectedCameraName,
                    () => setMoreMenuView('camera'),
                  )
                : null}
              {moreShowsDevices && microphoneDevice
                ? renderSubmenuItem(
                    <Mic className="h-4 w-4" />,
                    t('callMicrophoneLabel'),
                    selectedMicrophoneName,
                    () => setMoreMenuView('microphone'),
                  )
                : null}
              {moreShowsDevices && speakerDevice
                ? renderSubmenuItem(
                    <Volume2 className="h-4 w-4" />,
                    t('callSpeakerLabel'),
                    selectedSpeakerName,
                    () => setMoreMenuView('speaker'),
                  )
                : null}
              {moreShowsBackground && backgroundEffect ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setMoreMenuView('effects')}
                  className={moreMenuItemClass}
                >
                  <span className="inline-flex items-center gap-2">
                    <CallBackgroundEffectTriggerIcon
                      control={backgroundEffect}
                      iconClassName="h-4 w-4"
                      strokeWidth={2}
                    />
                    {t('callBackgroundEffectLabel')}
                  </span>
                </button>
              ) : null}
              {moreShowsLeave ? (
                <>
                  {showAdvancedCallControls ||
                  backgroundEffectAvailable ||
                  cameraDevice ||
                  microphoneDevice ||
                  speakerDevice ? (
                    <div className="-mx-0 my-1 h-px bg-neutral-6" />
                  ) : null}
                  <button
                    type="button"
                    role="menuitem"
                    disabled={callState === 'disconnecting'}
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      onLeave();
                    }}
                    className={moreMenuItemClass}
                  >
                    <span className="inline-flex items-center gap-2 text-red-600">
                      <CallHangUpIcon className="h-4 w-4" strokeWidth={1.75} />
                      {t('callLeave')}
                    </span>
                  </button>
                </>
              ) : null}
            </>
          ) : moreMenuView === 'capture' ? (
            captureMenuBody
          ) : moreMenuView === 'effects' ? (
            renderEffectsMenuBody(moreMenuBackButton)
          ) : moreMenuView === 'camera' ? (
            renderCameraMenuBody(moreMenuBackButton)
          ) : moreMenuView === 'microphone' ? (
            renderMicrophoneMenuBody(moreMenuBackButton)
          ) : moreMenuView === 'speaker' ? (
            renderSpeakerMenuBody(moreMenuBackButton)
          ) : (
            renderAudioMenuBody(moreMenuBackButton)
          )}
        </div>
      ) : null}
      {/* Reactions moved into More: the full picker opens from More's "Reactions" item. */}
      {moreShowsRaiseHand && callReactionsToolbarVisible ? (
        <HumanChatPanelCallReactPopover
          {...callReactPopoverProps}
          disabled={controlsDisabled}
          hideTrigger
        />
      ) : null}
    </div>
  );
  const micButton = (
    <button
      type="button"
      onClick={onToggleMic}
      disabled={controlsDisabled}
      className={cn(
        isMicrophoneMuted ? micMutedBtn : neutralBtn,
        'inline-flex items-center justify-center',
        'disabled:cursor-not-allowed',
        controlsDisabled && 'opacity-50',
      )}
      title={t('callControlsMicrophone')}
      aria-label={
        isMicrophoneMuted
          ? t('callControlsMicrophoneMutedAria')
          : t('callControlsMicrophoneUnmutedAria')
      }
    >
      {isMicrophoneMuted ? (
        <MicOff className={toneIcon('red')} strokeWidth={lucideStroke} />
      ) : (
        <Mic className={icon} strokeWidth={lucideStroke} />
      )}
    </button>
  );
  const cameraButton = (
    <button
      type="button"
      onClick={onToggleCamera}
      disabled={controlsDisabled}
      className={cn(
        isLocalVideoMuted ? camOffBtn : neutralBtn,
        'inline-flex items-center justify-center',
        'disabled:cursor-not-allowed',
        controlsDisabled && 'opacity-50',
      )}
      title={t('callControlsCamera')}
      aria-label={
        isLocalVideoMuted
          ? t('callControlsCameraOffAria')
          : t('callControlsCameraOnAria')
      }
    >
      {isLocalVideoMuted ? (
        <VideoOff className={toneIcon('red')} strokeWidth={lucideStroke} />
      ) : (
        <Video className={icon} strokeWidth={lucideStroke} />
      )}
    </button>
  );
  /** The receive-quality picker (someone else's share): in the drawer, or in the bar without one. */
  const shareQualityMenu = (
    <HumanChatPanelCallShareQualityMenu
      triggerClassName={cn(
        shareIdleBtn,
        'inline-flex items-center justify-center',
      )}
      iconClassName={icon}
      iconStrokeWidth={lucideStroke}
      pip={isPipDensity}
      dark={isFull}
      side={toolsSide}
    />
  );
  const shareButtons = (
    <>
      <HumanChatPanelCallScreenshareMenu
        isScreensharing={isScreensharing}
        disabled={controlsDisabled}
        remoteScreenshareActive={remoteScreenshareActive}
        onStartScreenshare={onStartScreenshare}
        onStopScreenshare={onStopScreenshare}
        triggerClassName={cn(
          isScreensharing ? shareActiveBtn : shareIdleBtn,
          'inline-flex items-center justify-center',
          'disabled:cursor-not-allowed',
          controlsDisabled && 'opacity-50',
        )}
        activeTriggerClassName="inline-flex items-center justify-center"
        iconClassName={isScreensharing ? toneIcon('green') : icon}
        iconStrokeWidth={lucideStroke}
      />
      {drawerMode ? null : shareQualityMenu}
    </>
  );
  const reactButton = (
    <HumanChatPanelCallReactPopover
      {...callReactPopoverProps}
      disabled={controlsDisabled}
    />
  );
  const leaveButton = (
    <button
      type="button"
      onClick={onLeave}
      disabled={callState === 'disconnecting'}
      className={cn(
        leaveBtn,
        'disabled:cursor-not-allowed',
        callState === 'disconnecting' && 'opacity-50',
      )}
      title={t('callLeave')}
      aria-label={t('callLeave')}
    >
      <CallHangUpIcon className={leaveIcon} strokeWidth={lucideStroke} />
    </button>
  );
  /**
   * Floating bar, one group per purpose: [mic camera background] [share quality react layout]
   * [record settings more] [leave]. What does not fit moves into More; Leave always stays.
   */
  const drawerBarGroups: Array<{
    id: string;
    items: ReactNode;
    count: number;
  }> = (() => {
    const shareItems =
      (showShareButtons ? 1 : 0) + (callReactionsToolbarVisible ? 1 : 0);
    /**
     * With one button on the right (a phone has no share), it sits in the middle of that side:
     * a spacer on each side, sized so the group keeps the width of two buttons and Leave stays
     * centred (two buttons and one 4px gap = one button, two gaps and two spacers).
     */
    const halfSpacer =
      shareItems === 1 ? (
        <span
          aria-hidden
          data-call-bar-spacer=""
          className="shrink-0"
          style={{ width: (floating.buttonPx - 4) / 2 }}
        />
      ) : null;
    return [
      {
        id: 'media',
        items: (
          <>
            {micButton}
            {cameraButton}
          </>
        ),
        count: 1,
      },
      { id: 'leave', items: leaveButton, count: 1 },
      {
        id: 'share',
        items: (
          <>
            {halfSpacer}
            {showShareButtons ? shareButtons : null}
            {callReactionsToolbarVisible ? reactButton : null}
            {halfSpacer}
          </>
        ),
        count: shareItems > 0 ? 1 : 0,
      },
    ];
  })();
  const floatingGroupList: Array<{
    id: string;
    items: ReactNode;
    count: number;
  }> = drawerMode
    ? drawerBarGroups
    : [
        {
          id: 'media',
          items: leaveOnly ? null : (
            <>
              {micButton}
              {cameraButton}
              {barOverflow.has('background')
                ? null
                : renderEffectsMenu('start')}
            </>
          ),
          count: leaveOnly ? 0 : 1,
        },
        {
          id: 'share',
          items: (
            <>
              {!leaveOnly && showShareButtons ? shareButtons : null}
              {callReactionsToolbarVisible && !barOverflow.has('react')
                ? reactButton
                : null}
              {leaveOnly ? null : floating.layoutSlot}
            </>
          ),
          count:
            (!leaveOnly && showShareButtons) ||
            (callReactionsToolbarVisible && !barOverflow.has('react')) ||
            (!leaveOnly && floating.layoutSlot)
              ? 1
              : 0,
        },
        {
          id: 'tools',
          items: leaveOnly ? null : (
            <>
              {showCaptureControls && !barOverflow.has('record')
                ? renderCaptureMenu
                : null}
              {showAdvancedCallControls && !barOverflow.has('settings')
                ? renderAudioSettingsMenu
                : null}
              {showMoreMenu ? renderMoreMenu : null}
            </>
          ),
          count:
            !leaveOnly &&
            ((showAdvancedCallControls &&
              (!barOverflow.has('record') || !barOverflow.has('settings'))) ||
              showMoreMenu)
              ? 1
              : 0,
        },
        { id: 'leave', items: leaveButton, count: 1 },
      ];
  const floatingGroups = floatingGroupList.filter((group) => group.count > 0);
  /** Recording upload, limit warnings and errors: a line next to the toolbar. */
  const captureStatusNote =
    !isPipDensity &&
    showAdvancedCallControls &&
    recordingStatus === 'uploading' ? (
      <p
        className={cn(
          'text-[11px]',
          isFull ? 'text-white/85' : 'text-muted-foreground',
        )}
      >
        {t('callCaptureStatusSaving')}
      </p>
    ) : !isPipDensity && showAdvancedCallControls && recordingWarningMessage ? (
      <p
        className={cn(
          'text-[11px]',
          recordingWarning?.code.endsWith('_critical')
            ? callAccentAlertText
            : isFull
            ? 'text-white/85'
            : 'text-muted-foreground',
        )}
      >
        {recordingWarningMessage}
      </p>
    ) : !isPipDensity &&
      showAdvancedCallControls &&
      recordingStatus === 'error' &&
      recordingError?.trim() ? (
      <div className="flex flex-wrap items-center gap-2">
        <p className={cn('text-[11px]', callAccentAlertText)}>
          {recordingError}
        </p>
        {canRetryRecordingUpload && onRetryRecordingUpload ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn(
              'h-6 px-2 text-[10px]',
              callAccentAlertActionButtonClassName,
            )}
            onClick={() => void onRetryRecordingUpload()}
          >
            {t('callCaptureRetryUpload')}
          </Button>
        ) : null}
      </div>
    ) : null;
  /** Tile-sized corners: 8 px in the large views, 6 px in small windows. */
  const glassRadius = floating.compact ? 'rounded-[6px]' : 'rounded-[8px]';
  const drawerItems: Array<{ id: string; node: ReactNode }> = drawerMode
    ? (
        [
          showBackgroundEffectControl && backgroundEffect
            ? { id: 'background', node: renderEffectsMenu('end') }
            : null,
          showCaptureControls
            ? { id: 'record', node: renderCaptureMenu }
            : null,
          showAdvancedCallControls || hasDeviceSettings
            ? { id: 'settings', node: renderAudioSettingsMenu }
            : null,
          floating.layoutSlot
            ? { id: 'layout', node: floating.layoutSlot }
            : null,
          shareQualityVisible
            ? { id: 'quality', node: shareQualityMenu }
            : null,
        ] as Array<{ id: string; node: ReactNode } | null>
      ).filter((item) => item !== null)
    : [];
  /** The collapsed tab keeps the height of the open bar. */
  const drawerTabHeight =
    drawerItems.length * floating.buttonPx +
    Math.max(0, drawerItems.length - 1) * 4 +
    10;
  const drawerNode =
    drawerMode && drawerHost && drawerItems.length > 0
      ? createPortal(
          <div
            data-call-settings-drawer={drawerOpen ? 'open' : 'closed'}
            className="pointer-events-none flex items-center text-white"
          >
            {drawerOpen ? (
              <div
                role="group"
                aria-label={t('callSettingsDrawerLabel')}
                data-call-settings-panel=""
                onPointerDown={(event) => event.stopPropagation()}
                className="pointer-events-auto relative isolate mr-[4px] flex flex-col items-center gap-[4px] border border-transparent p-[4px]"
              >
                <span
                  aria-hidden
                  data-call-settings-glass=""
                  className={cn(
                    'pointer-events-none absolute -inset-px -z-10 border border-white/12 bg-black/45 shadow-[0_8px_28px_-12px_rgba(0,0,0,0.6)] backdrop-blur-md backdrop-saturate-150',
                    glassRadius,
                  )}
                />
                {drawerItems.map((item) => (
                  <Fragment key={item.id}>{item.node}</Fragment>
                ))}
              </div>
            ) : null}
            <button
              type="button"
              data-call-settings-drawer-toggle=""
              aria-expanded={drawerOpen}
              aria-label={
                drawerOpen
                  ? t('callSettingsDrawerHide')
                  : t('callSettingsDrawerShow')
              }
              title={
                drawerOpen
                  ? t('callSettingsDrawerHide')
                  : t('callSettingsDrawerShow')
              }
              onPointerDown={(event) => event.stopPropagation()}
              onClick={toggleDrawer}
              style={{ height: drawerTabHeight }}
              className={cn(
                'pointer-events-auto inline-flex w-[28px] shrink-0 items-center justify-center border border-r-0 border-white/12 bg-black/45 text-white/75 backdrop-blur-md backdrop-saturate-150 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 motion-reduce:transition-none',
                floating.compact ? 'rounded-l-[6px]' : 'rounded-l-[8px]',
              )}
            >
              {drawerOpen ? (
                <ChevronRight className="h-3.5 w-3.5" aria-hidden />
              ) : (
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
              )}
            </button>
          </div>,
          drawerHost,
        )
      : null;
  return (
    <>
      {drawerNode}
      <AlertDialog
        open={!isPipDensity && stopConfirmStep === 'recording'}
        onOpenChange={(open) => {
          if (!open) setStopConfirmStep('none');
        }}
      >
        <AlertDialogContent
          viewport="full"
          overlayClassName="bg-black/75 backdrop-blur-sm supports-[backdrop-filter]:bg-black/65"
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('callCaptureConfirmStopRecordingTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('callCaptureConfirmStopRecording')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('callCaptureConfirmCancel')}
            </AlertDialogCancel>
            <Button
              type="button"
              colorVariant="accent"
              onClick={confirmStopCapture}
            >
              {t('callCaptureConfirmStopRecordingAction')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={!isPipDensity && stopConfirmStep === 'transcript'}
        onOpenChange={(open) => {
          if (!open) setStopConfirmStep('none');
        }}
      >
        <AlertDialogContent
          viewport="full"
          overlayClassName="bg-black/75 backdrop-blur-sm supports-[backdrop-filter]:bg-black/65"
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('callCaptureConfirmStopTranscriptTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('callCaptureConfirmStopTranscript')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('callCaptureConfirmCancel')}
            </AlertDialogCancel>
            <Button
              type="button"
              colorVariant="accent"
              onClick={confirmStopCapture}
            >
              {t('callCaptureConfirmStopTranscriptAction')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <div
        ref={toolbarRootRef}
        role="group"
        aria-label={t('callToolbarLabel')}
        className={cn(
          'touch-manipulation',
          isFull &&
            cn(
              'pointer-events-none flex items-center gap-1',
              isVertical
                ? popoverSide === 'left'
                  ? 'flex-row-reverse'
                  : 'flex-row'
                : popoverSide === 'bottom'
                ? 'flex-col'
                : 'flex-col-reverse',
            ),
        )}
        onPointerDown={(event) => {
          event.stopPropagation();
        }}
      >
        {isFull ? (
          <div
            data-call-controls-bar={floating.orientation}
            data-call-controls-tight={barTight ? '' : undefined}
            data-call-controls-wrap={barWrap ? '' : undefined}
            /** Even the tightest row does not fit (tiny PiP): wrap, Leave stays in view. */
            style={
              barWrap
                ? isVertical
                  ? { maxHeight: floating.availablePx }
                  : { maxWidth: floating.availablePx }
                : undefined
            }
            className={cn(
              /**
               * No filter on the bar itself: `backdrop-filter` would make it the containing
               * block of its `position: fixed` PiP menus. The glass is a layer behind the content
               * (`isolate` keeps it inside the bar); the transparent border keeps the size.
               */
              'pointer-events-auto relative isolate flex items-center border border-transparent p-[4px] text-white',
              isVertical ? 'flex-col' : 'flex-row',
              barTight ? 'gap-[4px]' : 'gap-[6px]',
              barWrap && 'flex-wrap justify-center',
            )}
          >
            <span
              aria-hidden
              data-call-controls-glass=""
              className={cn(
                'pointer-events-none absolute -inset-px -z-10 border border-white/12 bg-black/45 shadow-[0_8px_28px_-12px_rgba(0,0,0,0.6)] backdrop-blur-md backdrop-saturate-150',
                glassRadius,
              )}
            />
            {floating.gripSlot}
            {floatingGroups.map((group, index) => (
              <Fragment key={group.id}>
                {index > 0 && !barTight ? (
                  <span
                    aria-hidden
                    data-call-controls-hairline=""
                    className={cn(
                      'shrink-0 bg-white/12',
                      isVertical
                        ? 'mx-[4px] h-px self-stretch'
                        : 'my-[4px] w-px self-stretch',
                    )}
                  />
                ) : null}
                <div
                  data-call-controls-group={group.id}
                  className={cn(
                    'flex items-center gap-[4px]',
                    isVertical && 'flex-col',
                  )}
                >
                  {group.items}
                </div>
              </Fragment>
            ))}
          </div>
        ) : (
          <div className="flex w-auto items-center">
            <div className={cn('flex items-center', toolbarButtonGap)}>
              {!leaveOnly ? (
                <>
                  {micButton}
                  {cameraButton}
                  {showAdvancedCallControls ? shareButtons : null}
                  {callReactionsToolbarVisible ? reactButton : null}
                  {showCaptureControls ? renderCaptureMenu : null}
                  {showAdvancedCallControls ? renderAudioSettingsMenu : null}
                  {renderEffectsMenu()}
                  {showMoreMenu ? renderMoreMenu : null}
                </>
              ) : null}
              {leaveOnly && callReactionsToolbarVisible ? reactButton : null}
              {leaveButton}
              {leaveOnly && onRefresh ? (
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={controlsDisabled}
                  className={cn(refreshBtn, 'disabled:cursor-not-allowed')}
                  title={t('callRefreshWithVideoShort')}
                  aria-label={t('callRefreshWithVideoShort')}
                  aria-busy={controlsDisabled}
                >
                  {controlsDisabled ? (
                    <Loader2
                      className={cn(icon, 'animate-spin')}
                      strokeWidth={lucideStroke}
                    />
                  ) : (
                    <RefreshCw className={icon} strokeWidth={lucideStroke} />
                  )}
                </button>
              ) : null}
            </div>
          </div>
        )}
        {/* #2862: the floating toolbar's window shows these as notices instead. */}
        {captureStatusNote && variant !== 'floating' ? (
          <div
            className={cn(
              isFull
                ? 'pointer-events-auto max-w-[min(22rem,calc(100%-1rem))] bg-black/60 px-2 py-0.5 text-white/90 backdrop-blur-md'
                : 'mt-1',
            )}
          >
            {captureStatusNote}
          </div>
        ) : null}
      </div>
    </>
  );
}
