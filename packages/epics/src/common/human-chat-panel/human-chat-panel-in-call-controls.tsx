'use client';

import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  AudioLines,
  Check,
  Camera,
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
import type { CallFloatingReactionStyle } from './call-zoom-reaction-catalog';
import { HumanChatPanelCallScreenshareMenu } from './human-chat-panel-call-screenshare-menu';
import { HumanChatPanelCallShareQualityMenu } from './human-chat-panel-call-share-quality-menu';
import {
  callAccentAlertActionButtonClassName,
  callAccentAlertText,
} from './call-accent-alert-styles';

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
  onLeave: () => void;
  /** #2456: reconnect this tab's own session with a fresh identity — same "Refresh call"
   * mechanism used to rejoin from a different tab, now also offered on the tab that already
   * holds the live session. Only rendered in `leave_only` mode, next to the hangup button. */
  onRefresh?: () => void;
  /** In header strip: compact buttons; in full view: larger, high-contrast on video. */
  variant?: 'inBanner' | 'fullView';
  /** Compact row alignment for dock/banner usage. */
  inBannerLayout?: 'inline' | 'balanced' | 'centered';
  /** Tighter controls for Document Picture-in-Picture floating window. */
  density?: 'default' | 'compact' | 'pip';
  /** Leave-only mode for in-chat convenience controls. */
  controlsMode?: 'full' | 'leave_only' | 'screenshare_essential';
  canSendCallReactions?: boolean;
  localHandRaised?: boolean;
  onSendReaction?: (
    emoji: string,
    style?: CallFloatingReactionStyle,
  ) => void | Promise<void>;
  onToggleRaiseHand?: () => void | Promise<void>;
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
  onLeave,
  onRefresh,
  variant = 'inBanner',
  inBannerLayout = 'inline',
  density = 'default',
  controlsMode = 'full',
  canSendCallReactions = false,
  localHandRaised = false,
  onSendReaction,
  onToggleRaiseHand,
  includeReactionsWhenLeaveOnly = false,
}: HumanChatPanelInCallControlsProps) {
  const t = useTranslations('HumanChatPanel');
  const isMobile = useIsMobile() ?? false;
  const prefersCoarsePointer = usePrefersCoarsePointer() ?? false;
  const isTouchToolbar = isMobile || prefersCoarsePointer;
  const bannerCircleSize = isTouchToolbar ? 'h-11 w-11' : 'h-8 w-8';
  const bannerBarHeight = isTouchToolbar ? 'h-11' : 'h-8';
  const showAdvancedCallControls = !isMobile;
  const { controlsDisabled } = getCallControlsPhase(callState);
  const isCompact = density === 'compact' || density === 'pip';
  const isPipDensity = density === 'pip';
  const [isAudioMenuOpen, setIsAudioMenuOpen] = useState(false);
  const audioMenuRef = useRef<HTMLDivElement | null>(null);
  const [isCaptureMenuOpen, setIsCaptureMenuOpen] = useState(false);
  const captureMenuRef = useRef<HTMLDivElement | null>(null);
  const [isReactMenuOpen, setIsReactMenuOpen] = useState(false);
  /** Share toolbar overflow: record, mic setup and leave (they would not fit the narrow share dock / PiP). */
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
  const isFull = variant === 'fullView';
  const isCenteredInBanner =
    !isFull && !isCompact && inBannerLayout === 'centered';
  const useMobileCenteredToolbar = isMobile && isCenteredInBanner;
  /**
   * Full view modal: §3.4.4.4 — white glyphs on dark / green / red (not
   * `text-foreground` on near-black / green where Lucide would read as black).
   */
  /** Explicit px — project `--spacing-7` is 40px; grid stretch ignores nominal Tailwind sizes. */
  const pipToolbarBtn =
    'box-border h-[28px] w-[28px] min-h-[28px] min-w-[28px] max-h-[28px] max-w-[28px] shrink-0 flex-none p-0';
  const fullViewControlSize = isPipDensity
    ? pipToolbarBtn
    : 'h-10 min-w-10 max-w-11 sm:h-11 sm:min-w-11';
  const fullViewIcon = isPipDensity
    ? 'h-3.5 w-3.5 text-white stroke-white'
    : 'h-5 w-5 text-white stroke-white';
  /** Same size and styling in PiP as the embedded dock — no separate compact tier. */
  const compactBtn =
    'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border/60 bg-background text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline focus-visible:ring-2 focus-visible:ring-ring';
  const baseBtn = isFull
    ? cn(
        fullViewControlSize,
        'inline-flex items-center justify-center rounded-full border border-zinc-600/80 bg-zinc-900/90 text-white shadow-sm backdrop-blur-sm transition-colors hover:bg-zinc-800/95 focus-visible:outline focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
        !isPipDensity && 'px-2.5',
      )
    : isCompact
    ? compactBtn
    : cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border border-border/60 bg-background/95 text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline focus-visible:ring-2 focus-visible:ring-ring',
        bannerCircleSize,
      );
  const neutralBtn = isFull
    ? baseBtn
    : isCompact
    ? compactBtn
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
        fullViewControlSize,
        'inline-flex items-center justify-center rounded-full border border-red-800/25 bg-red-600 text-white shadow-sm transition-colors hover:bg-red-700 focus-visible:outline focus-visible:ring-2 focus-visible:ring-red-500/50 disabled:opacity-50',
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
  const micMutedBtn = isFull
    ? cn(baseBtn, 'border-rose-500/50 bg-rose-900/50 hover:bg-rose-900/70')
    : isCompact
    ? cn(
        compactBtn,
        'border-destructive/30 bg-destructive/12 text-destructive hover:bg-destructive/20',
      )
    : cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border border-destructive/30 bg-destructive/12 text-destructive shadow-sm hover:bg-destructive/20',
        bannerCircleSize,
      );
  const shareActiveBtn = isFull
    ? cn(
        baseBtn,
        isPipDensity
          ? 'border-emerald-500/60 bg-emerald-600/90 ring-1 ring-inset ring-emerald-400/35 hover:bg-emerald-500/90'
          : 'ring-2 ring-white/25 border-emerald-500/60 bg-emerald-600/90 hover:bg-emerald-500/90',
      )
    : isPipDensity
    ? cn(
        compactBtn,
        'border-emerald-500/55 bg-emerald-600/90 text-white ring-2 ring-emerald-500/25 hover:bg-emerald-500/90',
      )
    : isCompact
    ? cn(
        compactBtn,
        'border-emerald-500/55 bg-emerald-600/90 text-white ring-2 ring-emerald-500/25 hover:bg-emerald-500/90',
      )
    : cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border border-emerald-500/55 bg-emerald-600/90 text-white shadow-sm ring-2 ring-emerald-500/25 transition-colors hover:bg-emerald-500/90',
        bannerCircleSize,
      );
  /** Share is neutral until local screenshare is active; green matches “presenting” state. */
  const shareIdleBtn = neutralBtn;
  const camOffBtn = isFull
    ? cn(baseBtn, 'border-rose-500/50 bg-rose-900/50 hover:bg-rose-900/70')
    : isCompact
    ? cn(
        compactBtn,
        'border-destructive/30 bg-destructive/12 text-destructive hover:bg-destructive/20',
      )
    : cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border border-destructive/30 bg-destructive/12 text-destructive shadow-sm hover:bg-destructive/20',
        bannerCircleSize,
      );
  const icon = isFull ? fullViewIcon : 'h-4 w-4';
  /** Production in-banner toolbar uses lighter Lucide strokes than full-view chrome. */
  const lucideStroke = isFull ? 2 : 1.75;
  const menuChevronClass = (menuOpen: boolean) =>
    cn(
      isFull ? 'h-4 w-4 text-white' : 'h-3.5 w-3.5',
      'shrink-0 opacity-70 transition-transform duration-200',
      menuOpen && 'rotate-180',
    );
  /** Icon + chevron menus — same circular footprint as the reactions trigger. */
  const toolbarMenuTriggerBtn = isFull
    ? cn(
        'inline-flex shrink-0 items-center justify-center gap-0.5 rounded-full border border-zinc-600/80 bg-zinc-900/90 text-white shadow-sm backdrop-blur-sm transition-colors hover:bg-zinc-800/95 focus-visible:outline focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
        isPipDensity
          ? pipToolbarBtn
          : 'box-border h-10 w-10 min-h-10 min-w-10 max-h-10 max-w-10 px-0',
      )
    : cn(
        'inline-flex shrink-0 items-center justify-center gap-0.5 rounded-full border border-border/60 bg-background text-foreground shadow-sm transition-colors hover:bg-muted focus-visible:outline focus-visible:ring-2 focus-visible:ring-ring',
        isTouchToolbar ? 'h-11 w-11 px-0' : 'h-8 w-8 px-0',
      );
  const audioSettingsBtn = toolbarMenuTriggerBtn;
  const menuCheckIcon = isFull
    ? 'h-4 w-4 text-white'
    : 'h-4 w-4 text-foreground';
  const useSideAudioSettings =
    showAdvancedCallControls &&
    !isFull &&
    (isPipDensity ||
      (!isCompact &&
        (inBannerLayout === 'balanced' || inBannerLayout === 'centered')));
  /** Dock / fullscreen in-banner: mic+cam | share+hang up+react | record+sound. */
  const screenshareEssentialToolbar = controlsMode === 'screenshare_essential';
  const useSymmetricalDockToolbar =
    useSideAudioSettings && !screenshareEssentialToolbar;
  const leaveOnly = controlsMode === 'leave_only';
  const useWideToolbar =
    useMobileCenteredToolbar ||
    useSymmetricalDockToolbar ||
    screenshareEssentialToolbar;
  const dockToolbarGroupGap = isCenteredInBanner ? 'gap-2.5' : 'gap-2';
  const toolbarButtonGap = isPipDensity
    ? 'gap-1'
    : isCenteredInBanner
    ? 'gap-2.5 sm:gap-3'
    : isCompact
    ? 'gap-1'
    : 'gap-1.5 sm:gap-2';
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
    captureLive &&
      (isFull
        ? 'border-rose-500/50 bg-rose-950/80 text-white'
        : 'border-rose-500/45 bg-rose-500/10 text-rose-600'),
  );
  const renderCaptureOnAirIcon = (
    <span
      className={cn(
        'relative inline-flex items-center justify-center',
        isFull ? 'h-5 w-5' : 'h-4 w-4',
      )}
      aria-hidden
    >
      {capturePulsing || capturePending ? (
        <span
          className={cn(
            'absolute rounded-full animate-ping opacity-70',
            isFull ? 'h-2.5 w-2.5 bg-rose-400' : 'h-2 w-2 bg-rose-600',
          )}
        />
      ) : null}
      <Circle
        className={cn(
          'fill-none',
          isFull
            ? 'h-5 w-5 stroke-rose-400 text-rose-400'
            : 'h-4 w-4 stroke-rose-600 text-rose-600',
        )}
      />
      <span
        className={cn(
          'absolute rounded-full',
          isFull ? 'h-2.5 w-2.5 bg-rose-400' : 'h-2 w-2 bg-rose-600',
          capturePulsing && 'animate-pulse',
        )}
      />
    </span>
  );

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
    onSendReaction: (emoji: string, style?: CallFloatingReactionStyle) => {
      void onSendReaction?.(emoji, style);
    },
    onToggleRaiseHand: () => {
      void onToggleRaiseHand?.();
    },
    variant,
    density,
    iconStrokeWidth: lucideStroke,
  };

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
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
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  useEffect(() => {
    if (
      !isAudioMenuOpen &&
      !isCaptureMenuOpen &&
      !isReactMenuOpen &&
      !isMoreMenuOpen &&
      !isEffectsMenuOpen
    )
      return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMoreMenuOpen(false);
        setIsEffectsMenuOpen(false);
        setIsAudioMenuOpen(false);
        setIsCaptureMenuOpen(false);
        setIsReactMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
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

  const moreMenuItemClass =
    'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-1 transition-colors hover:bg-muted/80 disabled:cursor-not-allowed disabled:opacity-50';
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
        className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-1 transition-colors hover:bg-muted/80"
      >
        <span className="inline-flex items-center gap-2">
          <AudioLines className="h-4 w-4" />
          {t('callVoiceProcessingStandard')}
        </span>
        {voiceProcessingPreset === 'standard' ? (
          <Check className={menuCheckIcon} />
        ) : null}
      </button>
      <button
        type="button"
        role="menuitemradio"
        aria-checked={voiceProcessingPreset === 'voice_isolation'}
        disabled={isVoiceIsolationUnsupported}
        onClick={() => selectVoicePreset('voice_isolation')}
        className="flex w-full flex-col items-stretch gap-0.5 rounded-lg px-2 py-1.5 text-left text-1 transition-colors hover:bg-muted/80 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
      >
        <span className="flex w-full items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <MicVocal className="h-4 w-4" />
            {t('callVoiceProcessingIsolation')}
          </span>
          {voiceProcessingPreset === 'voice_isolation' ? (
            <Check className={menuCheckIcon} />
          ) : null}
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
        className="flex w-full flex-col items-stretch gap-0.5 rounded-lg px-2 py-1.5 text-left text-1 transition-colors hover:bg-muted/80 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
      >
        <span className="flex w-full items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <Music2 className="h-4 w-4" />
            {t('callVoiceProcessingMusic')}
          </span>
          {voiceProcessingPreset === 'music' ? (
            <Check className={menuCheckIcon} />
          ) : null}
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
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-1 transition-colors hover:bg-muted/80 disabled:cursor-not-allowed disabled:opacity-50"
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
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-1 transition-colors hover:bg-muted/80 disabled:cursor-not-allowed disabled:opacity-50"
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
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-1 transition-colors hover:bg-muted/80"
          >
            <span className="inline-flex items-center gap-2">
              <FileText className="h-4 w-4" />
              {t('callCaptureModeTranscriptOnly')}
            </span>
            {capturePreferenceSelected &&
            capturePreference === 'transcript_only' ? (
              <Check className={menuCheckIcon} />
            ) : null}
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
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-1 transition-colors hover:bg-muted/80"
          >
            <span className="inline-flex items-center gap-2">
              <Disc className="h-4 w-4 text-rose-600 fill-rose-600 stroke-rose-600" />
              {t('callCaptureModeRecordingWithTranscript')}
            </span>
            {capturePreferenceSelected &&
            capturePreference === 'recording_with_transcript' ? (
              <Check className={menuCheckIcon} />
            ) : null}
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
      {renderSubmenuItem(
        <SlidersHorizontal className="h-4 w-4" />,
        t('callVoiceProcessingLabel'),
        voicePresetLabel,
        () => setSettingsMenuView('audio'),
      )}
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
        <ChevronUp className={menuChevronClass(isAudioMenuOpen)} aria-hidden />
      </button>
      {isAudioMenuOpen ? (
        <div
          role="menu"
          className={cn(
            'z-[60] max-h-[min(70vh,calc(100dvh-8rem),var(--hypha-call-dock-popover-max-h,9999px))] overflow-y-auto rounded-xl border bg-popover px-2 py-2 text-popover-foreground shadow-xl',
            isPipDensity
              ? /**
                 * `fixed`, not `absolute` centered on the trigger — see the
                 * matching comment in human-chat-panel-call-react-popover.tsx
                 * (same bug, same fix: this trigger sits off-center in the
                 * toolbar, so trigger-relative centering can still clip an
                 * edge of the PiP window).
                 */
                'fixed bottom-14 left-1/2 w-[calc(100dvw-1rem)] max-w-72 -translate-x-1/2'
              : 'absolute bottom-full mb-2 right-0 min-w-52',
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
              className={cn(
                captureIconClass,
                isFull ? 'text-rose-400' : 'text-rose-600 dark:text-rose-400',
              )}
              strokeWidth={lucideStroke}
              aria-hidden
            />
          ) : (
            renderCaptureOnAirIcon
          )
        ) : (
          <Disc className={captureIdleIconClass} />
        )}
        <ChevronUp
          className={menuChevronClass(isCaptureMenuOpen)}
          aria-hidden
        />
      </button>
      {isCaptureMenuOpen ? (
        <div
          role="menu"
          onPointerDown={(event) => event.stopPropagation()}
          className={cn(
            'z-[70] max-h-[min(70vh,calc(100dvh-8rem),var(--hypha-call-dock-popover-max-h,9999px))] overflow-y-auto rounded-xl border bg-popover px-2 py-2 text-popover-foreground shadow-xl',
            isPipDensity
              ? 'fixed bottom-14 left-1/2 w-[calc(100dvw-1rem)] max-w-52 -translate-x-1/2'
              : 'absolute bottom-full mb-2 right-0 min-w-52',
            isFull && 'border-zinc-700 bg-zinc-900 text-white',
          )}
        >
          {captureMenuBody}
        </div>
      ) : null}
    </div>
  );
  /** The browser can run the effect; offered at every width (#2563). */
  const backgroundEffectAvailable = Boolean(backgroundEffect?.supported);
  /** Own toolbar button on wide screens; narrow screens use the More menu. */
  // Opening the Background menu (toolbar menu or More sub-view) lets the call layer draw the
  // space background and preload the images, so the tiles are real and switching is quick.
  const backgroundMenuVisible =
    isEffectsMenuOpen || (isMoreMenuOpen && moreMenuView === 'effects');
  const onBackgroundMenuOpen = backgroundEffect?.onMenuOpen;
  useEffect(() => {
    if (backgroundMenuVisible) onBackgroundMenuOpen?.();
  }, [backgroundMenuVisible, onBackgroundMenuOpen]);
  const showBackgroundEffectControl =
    showAdvancedCallControls && backgroundEffectAvailable;
  /** Narrow screens outside screenshare: a More menu holding Camera and Background (no Leave, it has a button). */
  const showCompactMoreMenu =
    !showAdvancedCallControls &&
    (backgroundEffectAvailable || Boolean(cameraDevice)) &&
    !screenshareEssentialToolbar &&
    !leaveOnly;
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
  const renderEffectsMenu = (align: 'left' | 'right' = 'right') =>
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
            iconClassName={icon}
            strokeWidth={lucideStroke}
          />
          <ChevronUp
            className={menuChevronClass(isEffectsMenuOpen)}
            aria-hidden
          />
        </button>
        {isEffectsMenuOpen ? (
          <div
            role="menu"
            onPointerDown={(event) => event.stopPropagation()}
            className={cn(
              'z-[60] max-h-[min(70vh,calc(100dvh-8rem),var(--hypha-call-dock-popover-max-h,9999px))] overflow-y-auto rounded-xl border bg-popover px-2 py-2 text-popover-foreground shadow-xl',
              isPipDensity
                ? 'fixed bottom-14 left-1/2 w-[calc(100dvw-1rem)] max-w-52 -translate-x-1/2'
                : cn(
                    'absolute bottom-full mb-2 min-w-56 max-w-72',
                    align === 'left' ? 'left-0' : 'right-0',
                  ),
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
              className={cn(
                captureIconClass,
                isFull ? 'text-rose-400' : 'text-rose-600 dark:text-rose-400',
              )}
              strokeWidth={lucideStroke}
              aria-hidden
            />
          ) : (
            renderCaptureOnAirIcon
          )
        ) : null}
        <ChevronUp className={menuChevronClass(isMoreMenuOpen)} aria-hidden />
      </button>
      {isMoreMenuOpen ? (
        <div
          role="menu"
          onPointerDown={(event) => event.stopPropagation()}
          className={cn(
            'z-[70] max-h-[min(70vh,calc(100dvh-8rem),var(--hypha-call-dock-popover-max-h,9999px))] overflow-y-auto rounded-xl border bg-popover px-2 py-2 text-popover-foreground shadow-xl',
            isPipDensity
              ? 'fixed bottom-14 left-1/2 w-[calc(100dvw-1rem)] max-w-72 -translate-x-1/2'
              : screenshareEssentialToolbar
              ? /**
                 * Relative to the toolbar row, not to the button: the narrow share
                 * panel clips its overflow, and a menu hanging from the last button
                 * lost its icons on the left (#2734).
                 */
                'absolute bottom-full left-1/2 mb-2 w-full max-w-72 -translate-x-1/2'
              : 'absolute bottom-full mb-2 right-0 min-w-52',
            isFull && 'border-zinc-700 bg-zinc-900 text-white',
          )}
        >
          {moreMenuView === 'root' ? (
            <>
              {showAdvancedCallControls ? (
                <>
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
                </>
              ) : null}
              {cameraDevice
                ? renderSubmenuItem(
                    <Camera className="h-4 w-4" />,
                    t('callCameraLabel'),
                    selectedCameraName,
                    () => setMoreMenuView('camera'),
                  )
                : null}
              {microphoneDevice
                ? renderSubmenuItem(
                    <Mic className="h-4 w-4" />,
                    t('callMicrophoneLabel'),
                    selectedMicrophoneName,
                    () => setMoreMenuView('microphone'),
                  )
                : null}
              {speakerDevice
                ? renderSubmenuItem(
                    <Volume2 className="h-4 w-4" />,
                    t('callSpeakerLabel'),
                    selectedSpeakerName,
                    () => setMoreMenuView('speaker'),
                  )
                : null}
              {backgroundEffectAvailable && backgroundEffect ? (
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
              {screenshareEssentialToolbar ? (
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
    </div>
  );
  return (
    <>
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
        role="group"
        aria-label={t('callToolbarLabel')}
        className={cn(
          (useWideToolbar || isPipDensity) && 'w-full',
          'touch-manipulation',
        )}
        onPointerDown={(event) => {
          event.stopPropagation();
        }}
      >
        <div
          className={cn(
            isFull
              ? 'flex w-full items-center justify-center'
              : useSymmetricalDockToolbar
              ? cn(
                  // Side groups never shrink below their buttons: a wider side takes the room the
                  // other side leaves instead of overflowing (#2789 toolbar polish).
                  'grid w-full min-w-0 grid-cols-[minmax(max-content,1fr)_auto_minmax(max-content,1fr)] items-center',
                  'gap-x-3 px-3 sm:gap-x-5 sm:px-5',
                )
              : useMobileCenteredToolbar
              ? 'flex w-full items-center justify-center gap-2.5 px-2'
              : isPipDensity
              ? 'flex w-full items-center justify-center gap-1'
              : 'flex w-auto items-center',
          )}
        >
          {screenshareEssentialToolbar ? (
            <div className="relative flex w-full items-center justify-center gap-2 px-2">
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
                  <MicOff className={icon} strokeWidth={lucideStroke} />
                ) : (
                  <Mic className={icon} strokeWidth={lucideStroke} />
                )}
              </button>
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
                  <VideoOff className={icon} strokeWidth={lucideStroke} />
                ) : (
                  <Video className={icon} strokeWidth={lucideStroke} />
                )}
              </button>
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
                  iconClassName={icon}
                  iconStrokeWidth={lucideStroke}
                />
                <HumanChatPanelCallShareQualityMenu
                  triggerClassName={cn(
                    shareIdleBtn,
                    'inline-flex items-center justify-center',
                  )}
                  iconClassName={icon}
                  iconStrokeWidth={lucideStroke}
                  pip={isPipDensity}
                  dark={isFull}
                />
              </>
              {renderMoreMenu}
            </div>
          ) : useSymmetricalDockToolbar ? (
            <>
              <div
                className={cn(
                  'flex min-w-0 items-center justify-end',
                  dockToolbarGroupGap,
                )}
              >
                {!leaveOnly ? (
                  <>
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
                        <MicOff className={icon} strokeWidth={lucideStroke} />
                      ) : (
                        <Mic className={icon} strokeWidth={lucideStroke} />
                      )}
                    </button>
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
                        <VideoOff className={icon} strokeWidth={lucideStroke} />
                      ) : (
                        <Video className={icon} strokeWidth={lucideStroke} />
                      )}
                    </button>
                    {renderEffectsMenu('left')}
                  </>
                ) : null}
              </div>
              <div
                className={cn(
                  'flex shrink-0 items-center justify-center',
                  dockToolbarGroupGap,
                )}
              >
                {!leaveOnly && showAdvancedCallControls ? (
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
                      iconClassName={icon}
                      iconStrokeWidth={lucideStroke}
                    />
                    <HumanChatPanelCallShareQualityMenu
                      triggerClassName={cn(
                        shareIdleBtn,
                        'inline-flex items-center justify-center',
                      )}
                      iconClassName={icon}
                      iconStrokeWidth={lucideStroke}
                      pip={isPipDensity}
                      dark={isFull}
                    />
                  </>
                ) : null}
                {leaveOnly && callReactionsToolbarVisible ? (
                  <HumanChatPanelCallReactPopover
                    {...callReactPopoverProps}
                    disabled={controlsDisabled}
                  />
                ) : null}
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
                  <CallHangUpIcon
                    className={leaveIcon}
                    strokeWidth={lucideStroke}
                  />
                </button>
                {!leaveOnly && callReactionsToolbarVisible ? (
                  <HumanChatPanelCallReactPopover
                    {...callReactPopoverProps}
                    disabled={controlsDisabled}
                  />
                ) : null}
              </div>
              <div
                className={cn(
                  'flex min-w-0 items-center justify-start',
                  dockToolbarGroupGap,
                )}
              >
                {!leaveOnly && showAdvancedCallControls ? (
                  <>
                    {renderCaptureMenu}
                    {renderAudioSettingsMenu}
                  </>
                ) : null}
              </div>
            </>
          ) : (
            <div
              className={cn(
                'flex items-center',
                toolbarButtonGap,
                (isFull || useMobileCenteredToolbar) && 'justify-center',
              )}
            >
              {!leaveOnly ? (
                <>
                  <button
                    type="button"
                    onClick={onToggleMic}
                    disabled={controlsDisabled}
                    className={cn(
                      isFull
                        ? isMicrophoneMuted
                          ? micMutedBtn
                          : baseBtn
                        : isMicrophoneMuted
                        ? micMutedBtn
                        : neutralBtn,
                      (isFull || isMicrophoneMuted) &&
                        'inline-flex items-center justify-center',
                      'disabled:cursor-not-allowed',
                      !isFull && controlsDisabled && 'opacity-50',
                    )}
                    title={t('callControlsMicrophone')}
                    aria-label={
                      isMicrophoneMuted
                        ? t('callControlsMicrophoneMutedAria')
                        : t('callControlsMicrophoneUnmutedAria')
                    }
                  >
                    {isMicrophoneMuted ? (
                      <MicOff className={icon} strokeWidth={lucideStroke} />
                    ) : (
                      <Mic className={icon} strokeWidth={lucideStroke} />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onToggleCamera}
                    disabled={controlsDisabled}
                    className={cn(
                      isFull
                        ? isLocalVideoMuted
                          ? camOffBtn
                          : baseBtn
                        : isLocalVideoMuted
                        ? camOffBtn
                        : neutralBtn,
                      (isFull || isLocalVideoMuted) &&
                        'inline-flex items-center justify-center',
                      'disabled:cursor-not-allowed',
                      !isFull && controlsDisabled && 'opacity-50',
                    )}
                    title={t('callControlsCamera')}
                    aria-label={
                      isLocalVideoMuted
                        ? t('callControlsCameraOffAria')
                        : t('callControlsCameraOnAria')
                    }
                  >
                    {isLocalVideoMuted ? (
                      <VideoOff className={icon} strokeWidth={lucideStroke} />
                    ) : (
                      <Video className={icon} strokeWidth={lucideStroke} />
                    )}
                  </button>
                  {showAdvancedCallControls ? (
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
                          !isFull && controlsDisabled && 'opacity-50',
                        )}
                        activeTriggerClassName="inline-flex items-center justify-center"
                        iconClassName={icon}
                        iconStrokeWidth={lucideStroke}
                      />
                      <HumanChatPanelCallShareQualityMenu
                        triggerClassName={cn(
                          shareIdleBtn,
                          'inline-flex items-center justify-center',
                        )}
                        iconClassName={icon}
                        iconStrokeWidth={lucideStroke}
                        pip={isPipDensity}
                        dark={isFull}
                      />
                    </>
                  ) : null}
                  {callReactionsToolbarVisible ? (
                    <HumanChatPanelCallReactPopover
                      {...callReactPopoverProps}
                      disabled={controlsDisabled}
                    />
                  ) : null}
                  {showAdvancedCallControls ? renderCaptureMenu : null}
                  {showAdvancedCallControls ? renderAudioSettingsMenu : null}
                  {renderEffectsMenu()}
                  {showCompactMoreMenu ? renderMoreMenu : null}
                </>
              ) : null}
              {leaveOnly && callReactionsToolbarVisible ? (
                <HumanChatPanelCallReactPopover
                  {...callReactPopoverProps}
                  disabled={controlsDisabled}
                />
              ) : null}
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
                <CallHangUpIcon
                  className={leaveIcon}
                  strokeWidth={lucideStroke}
                />
              </button>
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
          )}
        </div>
        {!isPipDensity &&
        !isCompact &&
        showAdvancedCallControls &&
        recordingStatus === 'uploading' ? (
          <p className={cn('mt-1 text-[11px] text-muted-foreground')}>
            {t('callCaptureStatusSaving')}
          </p>
        ) : !isPipDensity &&
          showAdvancedCallControls &&
          recordingWarningMessage ? (
          <p
            className={cn(
              'mt-1 text-[11px]',
              recordingWarning?.code.endsWith('_critical')
                ? callAccentAlertText
                : 'text-muted-foreground',
            )}
          >
            {recordingWarningMessage}
          </p>
        ) : !isPipDensity &&
          showAdvancedCallControls &&
          recordingStatus === 'error' &&
          recordingError?.trim() ? (
          <div className="mt-1 flex flex-wrap items-center gap-2">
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
        ) : null}
      </div>
    </>
  );
}
