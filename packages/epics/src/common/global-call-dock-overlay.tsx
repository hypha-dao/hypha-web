'use client';

import { CallAttentionNameResolver } from './human-chat-panel/call-attention-name-resolver';
import { signalDetailPath } from '../coherence/lib/signal-detail-path';
import React from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import {
  AppWindow,
  ArrowUpRight,
  CheckCircle2,
  Fullscreen,
  Loader2,
  Maximize2,
  Minimize,
  Minimize2,
  X,
} from 'lucide-react';
import { getEnableCallDocumentPip } from '@hypha-platform/feature-flags/client';
import {
  useMatrix,
  useMe,
  useSpaceBySlug,
  type SpaceGroupCallCaptureMode,
} from '@hypha-platform/core/client';
import {
  useIsMobile,
  usePrefersCoarsePointer,
  MOBILE_BREAKPOINT_PX,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { usePathname, useRouter } from 'next/navigation';
import {
  DEFAULT_CALL_LAYOUT_CHOICES,
  HumanChatPanelCallLayoutMenu,
  HumanChatPanelCallSwitchConfirmDialog,
  HumanChatPanelCallRefreshConfirmDialog,
  HumanChatPanelScreenshareTakeoverDialog,
  persistCallLayoutChoice,
  readCallLayoutChoices,
  type CallCameraLayoutId,
  type CallLayoutChoices,
  type CallLayoutScope,
  type CallShareLayoutId,
  type CallFullViewPaneSplit,
  readCallFullViewPaneSplit,
  persistCallFullViewPaneSplit,
} from './human-chat-panel';
import {
  resolveScreenshareDockHeight,
  SCREENSHARE_FILMSTRIP_DOCK_WIDTH,
} from './human-chat-panel/call-screenshare-filmstrip-geometry';
import {
  CallOwnStatusIndicator,
  useCallOwnStatusChange,
} from './human-chat-panel/call-own-status-indicator';
import { useLocalCallConnectionStatus } from './human-chat-panel/call-connection-quality-context';
import {
  CallSurface,
  CallSurfaceHeader,
  callSurfaceHeaderButtonClass,
  type CallSurfaceControlsProps,
} from './human-chat-panel/call-surface';
import {
  persistCallControlsPlacement,
  readCallControlsPlacement,
  type CallControlsPlacement,
  type CallSurfaceMode,
} from './human-chat-panel/call-surface-chrome';
import {
  CALL_DOCUMENT_PIP_CALL,
  CALL_DOCUMENT_PIP_FILMSTRIP_WIDTH,
  clampCallDocumentPipWindowSize,
  resolveCallDocumentPipViewportMaxHeight,
  type CallDocumentPipWindowMode,
} from './human-chat-panel/call-document-pip-window-geometry';
import { useCallMemberLabelResolver } from './human-chat-panel/use-call-member-label-resolver';
import type { UseMembers } from '../spaces';
import { resolveSignalThreadByMatrixRoom } from './human-chat-panel/resolve-signal-thread-by-matrix-room';
import { useGlobalCallDock } from './global-call-dock-api';
import { toCallBackgroundEffectControl } from './human-chat-panel/human-chat-panel-call-background-effect-menu';
import { toCallCameraDeviceControl } from './human-chat-panel/human-chat-panel-call-camera-menu';
import {
  toCallMicrophoneDeviceControl,
  toCallSpeakerDeviceControl,
} from './human-chat-panel/human-chat-panel-call-audio-device-menu';
import { useHumanChatPanel } from './human-chat-panel-context';
import { getLocaleFromPath } from './get-locale-from-path';
import { useCallDockDocumentPip } from './use-call-dock-document-pip';
import {
  useStablePortalHost,
  useStablePortalHostFollowsPip,
} from './use-stable-portal-host';
import { useScreenshareTabAudioPrompt } from './human-chat-panel/use-screenshare-tab-audio-prompt';
import {
  buildCallSurfaceNotices,
  CallAttentionChip,
  CallNoticeSlot,
  useCallAttentionNotice,
  CALL_NOTICE_ID_RECORDING,
  CallRecordingChip,
  dismissCallSurfaceNoticeSource,
  useCallConnectionNotice,
  useCallNoticeQueue,
} from './human-chat-panel/call-notices';
import { pickUserVisibleMemberLabel } from './human-chat-panel/matrix-room-member-display';
import { useCallDocumentKeepalive } from './use-call-document-keepalive';
import { useCallSpaceAccent } from './human-chat-panel/use-call-space-accent';
import { callAccentAlertText } from './human-chat-panel/call-accent-alert-styles';
import { useCallBrowserFullscreen } from './use-call-browser-fullscreen';
import {
  classifyCallPipClose,
  isSharePickerNeedsClickError,
  shouldOpenPipOnCallStart,
} from './call-auto-pip';
import { useCallAutoPip, useCallAutoPipSupported } from './use-call-auto-pip';
import { shouldKeepCallBrowserFullscreen } from './call-browser-fullscreen';

const NO_CALL_LINE: readonly never[] = [];

type DockGeometry = {
  x: number;
  y: number;
  width: number;
  height: number;
};
type ResizeHandle =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'top'
  | 'right'
  | 'bottom'
  | 'left';

/** NEXT_PUBLIC_ENABLE_CALL_DOCUMENT_PIP is inlined at build time — safe to read once at module scope. */
const CALL_DOCUMENT_PIP_ENABLED = getEnableCallDocumentPip();

/**
 * Shown in the Document PiP window while its cloned stylesheets are still
 * loading. Deliberately inline-styled instead of Tailwind classes or any
 * shared component (e.g. `HumanChatPanelLoader`) — those depend on the very
 * stylesheet this is standing in for, so they'd render just as unstyled
 * during this window. CSS custom properties are safe to reference: those get
 * copied onto the PiP document synchronously, before the stylesheet link.
 */
function CallDocumentPipLoadingView() {
  const t = useTranslations('HumanChatPanel');
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={t('loading')}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        width: '100%',
        height: '100%',
        minHeight: 180,
        background: 'var(--background, #fff)',
        color: 'var(--muted-foreground, #71717a)',
      }}
    >
      <span
        style={{
          width: 20,
          height: 20,
          borderRadius: '9999px',
          border: '2px solid var(--muted, #e4e4e7)',
          borderTopColor: 'var(--color-accent-9, #4a65d8)',
          animation: 'hypha-call-pip-loading-spin 0.8s linear infinite',
        }}
      />
      <style>
        {
          '@keyframes hypha-call-pip-loading-spin { to { transform: rotate(360deg); } }'
        }
      </style>
    </div>
  );
}

const DOCK_GEOMETRY_KEY = 'hypha-global-call-dock-geometry-v2';
const DOCK_MARGIN_PX = 16;
const SNAP_EDGE_PX = 24;
// Minimum dock size (thumbnail mode baseline); resize can never go below this.
const DOCK_MIN_WIDTH = 480;
const DOCK_MIN_HEIGHT = 320;
const DOCK_MIN_WIDTH_NARROW = 280;
const DOCK_MIN_HEIGHT_NARROW = 220;
/** Keep the dock in a usable video-call aspect range and avoid extreme sizes. */
const DOCK_MAX_WIDTH = 880;
const DOCK_MAX_HEIGHT = 640;
/** Keep resizable dock geometry close to 16:9 so video tiles scale predictably. */
const DOCK_MIN_WIDTH_TO_HEIGHT = 1.45;
const DOCK_MAX_WIDTH_TO_HEIGHT = 1.85;
const THUMBNAIL_GEOMETRY: Pick<DockGeometry, 'width' | 'height'> = {
  width: DOCK_MIN_WIDTH,
  height: DOCK_MIN_HEIGHT,
};
/** Narrow strip while presenting: starts at the screen edge, can be moved and resized (#2734). */
const SCREENSHARE_DOCK_GEOMETRY: Pick<DockGeometry, 'width' | 'height'> = {
  width: SCREENSHARE_FILMSTRIP_DOCK_WIDTH,
  height: 480,
};
/** The toolbar buttons do not fit in less. */
const SCREENSHARE_DOCK_MIN_WIDTH = SCREENSHARE_FILMSTRIP_DOCK_WIDTH;
const SCREENSHARE_DOCK_MAX_WIDTH = 480;
const DEFAULT_PANE_SPLIT: Record<CallFullViewPaneSplit, number> = {
  sideBySide: 0.68,
  filmstrip: 0.72,
  speakerOnTop: 0.28,
};
const SESSION_ROOM_TO_SPACE_PREFIX = 'hypha-room-to-space-';

function readCallSpaceSlug(
  pinnedSpaceSlug: string | null,
  activeSpaceSlug: string | null,
  activeRoomId: string | null,
): string | null {
  const fromPinned = pinnedSpaceSlug?.trim();
  if (fromPinned) return fromPinned;
  if (!activeRoomId?.trim() || typeof window === 'undefined') {
    return activeSpaceSlug?.trim() || null;
  }
  try {
    const fromSession = window.sessionStorage
      .getItem(`${SESSION_ROOM_TO_SPACE_PREFIX}${activeRoomId.trim()}`)
      ?.trim();
    if (fromSession) return fromSession;
  } catch {
    // ignore session read failure
  }
  return activeSpaceSlug?.trim() || null;
}

/**
 * Resize a dock anchored with `right`/`bottom` offsets (`x`/`y` move toward bottom-right).
 * Positive x/y moves the dock toward the viewport bottom-right corner.
 */
function applyDockResize(
  handle: ResizeHandle,
  start: DockGeometry,
  dx: number,
  dy: number,
  clamp: (next: DockGeometry) => DockGeometry,
): DockGeometry {
  let { width, height } = start;

  switch (handle) {
    case 'top-left':
      width = start.width - dx;
      height = start.height - dy;
      break;
    case 'top-right':
      width = start.width + dx;
      height = start.height - dy;
      break;
    case 'bottom-left':
      width = start.width - dx;
      height = start.height + dy;
      break;
    case 'bottom-right':
      width = start.width + dx;
      height = start.height + dy;
      break;
    case 'top':
      height = start.height - dy;
      break;
    case 'bottom':
      height = start.height + dy;
      break;
    case 'left':
      width = start.width - dx;
      break;
    case 'right':
      width = start.width + dx;
      break;
  }

  /** Move by the size that was really applied, so the dock does not drift at its limits. */
  const sized = clamp({ ...start, width, height });
  return clamp({
    ...sized,
    x: handle.includes('right') ? start.x + sized.width - start.width : start.x,
    y: handle.includes('bottom')
      ? start.y + sized.height - start.height
      : start.y,
  });
}

function DockCornerGrip({ corner }: { corner: ResizeHandle }) {
  const pathD =
    corner === 'top-left'
      ? 'M2 10V2h8'
      : corner === 'top-right'
      ? 'M10 10V2H2'
      : corner === 'bottom-left'
      ? 'M2 2v8h8'
      : 'M10 2v8H2';

  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      className="pointer-events-none text-white/45"
      aria-hidden
    >
      <path
        d={pathD}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function DockResizeHandle({
  handle,
  ariaLabel,
  onResizeStart,
}: {
  handle: ResizeHandle;
  ariaLabel: string;
  onResizeStart: (
    handle: ResizeHandle,
  ) => (e: React.PointerEvent<HTMLDivElement>) => void;
}) {
  const isCorner =
    handle === 'top-left' ||
    handle === 'top-right' ||
    handle === 'bottom-left' ||
    handle === 'bottom-right';
  const positionClass =
    handle === 'top-left'
      ? 'left-0 top-0 z-[60] h-5 w-5 cursor-nwse-resize'
      : handle === 'top-right'
      ? 'right-0 top-0 z-[60] h-5 w-5 cursor-nesw-resize'
      : handle === 'bottom-left'
      ? 'left-0 bottom-0 z-[60] h-5 w-5 cursor-nesw-resize'
      : handle === 'bottom-right'
      ? 'right-0 bottom-0 z-[60] h-5 w-5 cursor-nwse-resize'
      : handle === 'top'
      ? 'left-5 right-5 top-0 z-[55] h-2.5 cursor-ns-resize'
      : handle === 'bottom'
      ? 'left-5 right-5 bottom-0 z-[55] h-2.5 cursor-ns-resize'
      : handle === 'left'
      ? 'bottom-20 left-0 top-5 z-[55] w-2.5 cursor-ew-resize'
      : 'bottom-20 right-0 top-5 z-[55] w-2.5 cursor-ew-resize';

  return (
    <div
      data-no-dock-drag
      data-resize-handle={handle}
      onPointerDown={onResizeStart(handle)}
      className={cn(
        'absolute flex touch-none items-center justify-center',
        positionClass,
      )}
      aria-label={ariaLabel}
      title={ariaLabel}
    >
      {isCorner ? <DockCornerGrip corner={handle} /> : null}
    </div>
  );
}

function getDockOffsetBounds(width: number, height: number) {
  if (typeof window === 'undefined') {
    return { minX: -1000, maxX: 0, minY: -1000, maxY: 0 };
  }
  const maxX = 0;
  const maxY = 0;
  const minX = 2 * DOCK_MARGIN_PX - window.innerWidth + width;
  const minY = 2 * DOCK_MARGIN_PX - window.innerHeight + height;
  return { minX, maxX, minY, maxY };
}

function readDockMinSize(): Pick<DockGeometry, 'width' | 'height'> {
  if (typeof window === 'undefined') {
    return { width: DOCK_MIN_WIDTH, height: DOCK_MIN_HEIGHT };
  }
  const narrow = window.innerWidth < MOBILE_BREAKPOINT_PX;
  const viewportMinWidth = Math.max(0, window.innerWidth - 2 * DOCK_MARGIN_PX);
  const viewportMinHeight = Math.max(
    0,
    window.innerHeight - 2 * DOCK_MARGIN_PX,
  );
  return {
    width: narrow
      ? Math.min(DOCK_MIN_WIDTH_NARROW, viewportMinWidth)
      : DOCK_MIN_WIDTH,
    height: narrow
      ? Math.min(DOCK_MIN_HEIGHT_NARROW, viewportMinHeight)
      : DOCK_MIN_HEIGHT,
  };
}

function clampDockGeometry(next: DockGeometry): DockGeometry {
  const dockMinSize = readDockMinSize();
  const viewportMaxWidth =
    typeof window === 'undefined'
      ? DOCK_MAX_WIDTH
      : Math.max(dockMinSize.width, window.innerWidth - 2 * DOCK_MARGIN_PX);
  const viewportMaxHeight =
    typeof window === 'undefined'
      ? DOCK_MAX_HEIGHT
      : Math.max(dockMinSize.height, window.innerHeight - 2 * DOCK_MARGIN_PX);
  const maxWidth = Math.min(DOCK_MAX_WIDTH, viewportMaxWidth);
  const maxHeight = Math.min(DOCK_MAX_HEIGHT, viewportMaxHeight);
  const minWidth = Math.min(dockMinSize.width, maxWidth);
  const minHeight = Math.min(dockMinSize.height, maxHeight);
  const safeWidth = Number.isFinite(next.width) ? next.width : minWidth;
  const safeHeight = Number.isFinite(next.height) ? next.height : minHeight;
  const safeX = Number.isFinite(next.x) ? next.x : 0;
  const safeY = Number.isFinite(next.y) ? next.y : 0;
  let width = Math.min(Math.max(safeWidth, minWidth), maxWidth);
  let height = Math.min(Math.max(safeHeight, minHeight), maxHeight);
  const ratio = width / height;
  if (ratio > DOCK_MAX_WIDTH_TO_HEIGHT) {
    height = Math.max(minHeight, width / DOCK_MAX_WIDTH_TO_HEIGHT);
  } else if (ratio < DOCK_MIN_WIDTH_TO_HEIGHT) {
    width = Math.max(minWidth, height * DOCK_MIN_WIDTH_TO_HEIGHT);
  }
  width = Math.min(Math.max(width, minWidth), maxWidth);
  height = Math.min(Math.max(height, minHeight), maxHeight);
  const bounds = getDockOffsetBounds(width, height);
  return {
    width,
    height,
    x: Math.min(Math.max(safeX, bounds.minX), bounds.maxX),
    y: Math.min(Math.max(safeY, bounds.minY), bounds.maxY),
  };
}

function snapDockGeometry(next: DockGeometry): DockGeometry {
  const bounds = getDockOffsetBounds(next.width, next.height);
  let x = next.x;
  let y = next.y;
  if (Math.abs(x - bounds.maxX) <= SNAP_EDGE_PX) x = bounds.maxX;
  if (Math.abs(x - bounds.minX) <= SNAP_EDGE_PX) x = bounds.minX;
  if (Math.abs(y - bounds.maxY) <= SNAP_EDGE_PX) y = bounds.maxY;
  if (Math.abs(y - bounds.minY) <= SNAP_EDGE_PX) y = bounds.minY;
  return { ...next, x, y };
}

function clampScreenshareDockGeometry(next: DockGeometry): DockGeometry {
  const viewportMaxHeight =
    typeof window === 'undefined'
      ? SCREENSHARE_DOCK_GEOMETRY.height
      : Math.max(280, window.innerHeight - 2 * DOCK_MARGIN_PX);
  const width = Math.min(
    SCREENSHARE_DOCK_MAX_WIDTH,
    Math.max(
      SCREENSHARE_DOCK_MIN_WIDTH,
      Number.isFinite(next.width)
        ? next.width
        : SCREENSHARE_DOCK_GEOMETRY.width,
    ),
  );
  const height = Math.min(
    viewportMaxHeight,
    Math.max(
      280,
      Number.isFinite(next.height)
        ? next.height
        : SCREENSHARE_DOCK_GEOMETRY.height,
    ),
  );
  const bounds = getDockOffsetBounds(width, height);
  return {
    width,
    height,
    x: Math.min(
      Math.max(Number.isFinite(next.x) ? next.x : bounds.maxX, bounds.minX),
      bounds.maxX,
    ),
    y: Math.min(
      Math.max(Number.isFinite(next.y) ? next.y : bounds.maxY, bounds.minY),
      bounds.maxY,
    ),
  };
}

/** The share panel's place; `size` once resized (else it follows the participants). */
type ShareDockChoice = Pick<DockGeometry, 'x' | 'y'> & {
  size: Pick<DockGeometry, 'width' | 'height'> | null;
};

function resolveScreenshareDockGeometry(
  participantCount = 1,
  /** The member's choice in this share; the bottom right corner otherwise. */
  chosen: ShareDockChoice | null = null,
  /** Measured header + bar of the share panel (#2597); estimated until measured. */
  chromePx: number | null = null,
): DockGeometry {
  return clampScreenshareDockGeometry({
    x: chosen?.x ?? 0,
    y: chosen?.y ?? 0,
    width: chosen?.size?.width ?? SCREENSHARE_DOCK_GEOMETRY.width,
    height:
      chosen?.size?.height ??
      resolveScreenshareDockHeight({
        participantCount: Math.max(1, participantCount),
        chromePx: chromePx ?? undefined,
      }),
  });
}

function readDockGeometry(): DockGeometry {
  if (typeof window === 'undefined') {
    return {
      x: 0,
      y: 0,
      width: THUMBNAIL_GEOMETRY.width,
      height: THUMBNAIL_GEOMETRY.height,
    };
  }
  try {
    const raw = window.localStorage.getItem(DOCK_GEOMETRY_KEY);
    if (!raw) {
      return {
        x: 0,
        y: 0,
        width: THUMBNAIL_GEOMETRY.width,
        height: THUMBNAIL_GEOMETRY.height,
      };
    }
    const parsed = JSON.parse(raw) as Partial<DockGeometry>;
    return {
      x: Number.isFinite(parsed.x) ? Number(parsed.x) : 0,
      y: Number.isFinite(parsed.y) ? Number(parsed.y) : 0,
      width: Number.isFinite(parsed.width)
        ? Number(parsed.width)
        : THUMBNAIL_GEOMETRY.width,
      height: Number.isFinite(parsed.height)
        ? Number(parsed.height)
        : THUMBNAIL_GEOMETRY.height,
    };
  } catch {
    return {
      x: 0,
      y: 0,
      width: THUMBNAIL_GEOMETRY.width,
      height: THUMBNAIL_GEOMETRY.height,
    };
  }
}

function persistDockGeometry(next: DockGeometry): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DOCK_GEOMETRY_KEY, JSON.stringify(next));
  } catch {
    // ignore persistence failure
  }
}

type GlobalCallDockOverlayProps = {
  useMembers: UseMembers;
  /**
   * Follows "go to the call's Space" (a main-app path: the Space's Signals
   * tab or a signal's page). Default: the router's `push`.
   */
  navigate?: (href: string) => void;
  /**
   * The page's language, for the links above. Default: the language in the
   * path (English without one); a path may not name it on a white-label host.
   */
  locale?: string;
  /** The recording and transcript menu is offered (default true). */
  captureAvailable?: boolean;
  /**
   * The header has the "Space" button, which opens the call's Space (default
   * true). Off on a white-label host: the visitor is already in the Space.
   */
  showSpaceButton?: boolean;
};

export function GlobalCallDockOverlay({
  useMembers,
  navigate,
  locale: pageLocale,
  captureAvailable = true,
  showSpaceButton = true,
}: GlobalCallDockOverlayProps) {
  const t = useTranslations('GlobalCallDock');
  const tCapture = useTranslations('HumanChatPanel');
  const isMobile = useIsMobile() ?? false;
  const prefersCoarsePointer = usePrefersCoarsePointer() ?? false;
  /** iPad and other touch tablets often exceed the mobile width breakpoint. */
  const isTouchDock = isMobile || prefersCoarsePointer;
  /**
   * #2863: a change of the own connection status (one rule, shared with the label and the
   * announcement) brings the hidden call chrome back. Decided here because the overlay outlives
   * the indicator when the call moves between the page and the PiP window.
   */
  const ownStatusChange = useCallOwnStatusChange(
    useLocalCallConnectionStatus()?.level ?? null,
  );
  const router = useRouter();
  const pathname = usePathname() ?? '';
  const { openHumanChatPanel, openCoherenceChat } = useHumanChatPanel();
  const { client, refreshSession, sessionRefreshFailedDuringCall } =
    useMatrix();
  const { person: me } = useMe();
  const {
    activeRoomId,
    activeSpaceSlug,
    pinnedCallSpaceSlug,
    showFloatingDock: callDockInUse,
    dockMode,
    setDockMode,
    pendingRoomSwitchConfirm,
    confirmRoomSwitch,
    cancelRoomSwitch,
    isRoomSwitchPending,
    pendingRefreshDeviceConfirm,
    confirmRefreshDevice,
    cancelRefreshDevice,
    callState,
    callKind,
    errorCode,
    screenshareErrorCode,
    dismissScreenshareError,
    screenshareTabAudioMissing,
    dismissScreenshareTabAudioHint,
    retryScreenshareWithTabAudio,
    cameraAccessBlocked,
    dismissCameraAccessBlocked,
    cameraDevices,
    selectedCameraDeviceId,
    cameraSwitching,
    setCameraDevice,
    refreshCameraDevices,
    cameraDeviceNotice,
    dismissCameraDeviceNotice,
    microphoneDevices,
    selectedMicrophoneDeviceId,
    microphoneSwitching,
    setMicrophoneDevice,
    refreshMicrophoneDevices,
    microphoneDeviceNotice,
    dismissMicrophoneDeviceNotice,
    speakerSelectionSupported,
    speakerDevices,
    selectedSpeakerDeviceId,
    setSpeakerDevice,
    refreshSpeakerDevices,
    dismissCallError,
    retryFromError,
    isLocalVideoMuted,
    isScreensharing,
    remoteScreenshareActive,
    othersInRoomCallCount,
    remoteMediaStall,
    feedVersion,
    activeSpeakerKey,
    inCallUserIdsForRoster,
    room,
    roomGroupCallDeviceCount,
    isMicrophoneMuted,
    setMicrophoneMuted,
    setCameraMuted,
    toggleScreensharing,
    setScreensharingEnabled,
    screenshareTakeoverIncoming,
    screenshareTakeoverPendingId,
    screenshareTakeoverDenied,
    approveScreenshareTakeover,
    denyScreenshareTakeover,
    cancelScreenshareTakeoverRequest,
    dismissScreenshareTakeoverPrompt,
    voiceProcessingPreset,
    setVoiceProcessingPreset,
    unsupportedVoiceProcessingConstraints,
    backgroundEffect,
    setBackgroundEffect,
    backgroundEffectStatus,
    backgroundEffectSlow,
    backgroundEffectSupported,
    spaceBackgroundImage,
    callSpaceLogoUrl,
    backgroundUploads,
    onBackgroundMenuOpen,
    captureMode,
    capturePreference,
    capturePreferenceSelected,
    setCapturePreference,
    startCapture,
    pauseCapture,
    resumeCapture,
    stopCapture,
    recordingStatus,
    recordingError,
    recordingWarning,
    canRetryRecordingUpload,
    retryRecordingUpload,
    captureConsent,
    leave,
    canSendCallReactions,
    localHandRaised,
    localMood,
    localEmojiCapped,
    sendReaction,
    sendMood,
    toggleRaiseHand,
    localAway,
    toggleAway,
    raisedHands,
    savedCapture,
    dismissSavedCapture,
    getTileReactions,
    isAttentionShown,
    getAttentionOrder,
    isAway,
    reactionsVersion,
    getCallEnergy,
  } = useGlobalCallDock();
  /** #2857: the dock also shows the "saved" screen for a moment after the call ended. */
  const showFloatingDock = callDockInUse || savedCapture?.afterCall === true;

  const {
    onStartScreenshare,
    onStopScreenshare,
    screenshareTabAudioPromptDialog,
  } = useScreenshareTabAudioPrompt({
    isScreensharing,
    remoteScreenshareActive,
    setScreensharingEnabled,
    toggleScreensharing,
  });

  /**
   * #2597: one stored layout without a share, one with; a share start never writes either. The
   * large views (maximized, full screen) and the compact windows (dock, PiP, phone) keep their own
   * pair (see `call-layout-choice.ts`), so a dock choice never changes the maximized one.
   */
  const [layoutChoice, setLayoutChoice] = React.useState<CallLayoutChoices>(
    DEFAULT_CALL_LAYOUT_CHOICES,
  );
  const [compactLayoutChoice, setCompactLayoutChoice] =
    React.useState<CallLayoutChoices>(DEFAULT_CALL_LAYOUT_CHOICES);
  /** Every picker selection, even of the current layout (leaves a tile focus in the stage). */
  const [layoutSelectionNonce, bumpLayoutSelectionNonce] = React.useReducer(
    (n: number) => n + 1,
    0,
  );
  /** #2597: the edge the floating controls sit on (stored per member). */
  const [controlsPlacement, setControlsPlacement] =
    React.useState<CallControlsPlacement>('bottom');
  const onControlsPlacementChange = React.useCallback(
    (next: CallControlsPlacement) => {
      persistCallControlsPlacement(next);
      setControlsPlacement(next);
    },
    [],
  );
  /** Measured header + bar of the own-share panel, so its height fits them exactly. */
  const [sharePanelChromePx, setSharePanelChromePx] = React.useState<
    number | null
  >(null);
  const onSharePanelChromeHeight = React.useCallback((px: number) => {
    setSharePanelChromePx((prev) => (prev === px ? prev : px));
  }, []);
  const [paneSplit, setPaneSplit] = React.useState<{
    sideBySide: number;
    filmstrip: number;
    speakerOnTop: number;
  }>(DEFAULT_PANE_SPLIT);
  const [geometry, setGeometry] = React.useState<DockGeometry>(
    clampDockGeometry({
      x: 0,
      y: 0,
      width: THUMBNAIL_GEOMETRY.width,
      height: THUMBNAIL_GEOMETRY.height,
    }),
  );
  const [dockStorageHydrated, setDockStorageHydrated] = React.useState(false);
  const preScreenshareDockRef = React.useRef<{
    geometry: DockGeometry;
    dockMode: 'thumbnail' | 'expanded' | 'fullscreen';
  } | null>(null);
  /** The share panel's place and size chosen by the member (#2734); forgotten when the share ends. */
  const shareDockChoiceRef = React.useRef<ShareDockChoice | null>(null);
  /** Tracks whether the user un-popped Document PiP during the current call — resets per call, not persisted. */
  const pipDismissedRef = React.useRef(false);
  /** The open PiP was opened by automatic PiP (Chrome closes those on return). */
  const pipOpenedAutomaticallyRef = React.useRef(false);
  const dockRef = React.useRef<HTMLDivElement | null>(null);
  /** The dock always portals into this one node; it is moved to the PiP body, never re-created. */
  const dockHost = useStablePortalHost();
  const lastNonFullscreenModeRef = React.useRef<'thumbnail' | 'expanded'>(
    dockMode === 'fullscreen' ? 'thumbnail' : dockMode,
  );
  const modeGeometryRef = React.useRef<{
    thumbnail: DockGeometry | null;
    expanded: DockGeometry | null;
  }>({
    thumbnail: null,
    expanded: null,
  });
  const persistTimeoutRef = React.useRef<number | null>(null);
  const latestGeometryRef = React.useRef<DockGeometry>(geometry);
  const dragRef = React.useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startOffsetX: number;
    startOffsetY: number;
  } | null>(null);
  const resizeRef = React.useRef<{
    pointerId: number;
    handle: ResizeHandle;
    startX: number;
    startY: number;
    startGeometry: DockGeometry;
  } | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const [isResizing, setIsResizing] = React.useState(false);
  const screenshareFilmstripParticipantCount = Math.max(
    1,
    roomGroupCallDeviceCount,
  );
  /**
   * #2740 M2: the PiP opened in the share click, before the share runs. It opens in
   * the share layout (it cannot resize itself later without a click inside it).
   */
  const [sharePipStarting, setSharePipStarting] = React.useState(false);
  const pipShareLayout = isScreensharing || sharePipStarting;
  const documentPipWindowMode: CallDocumentPipWindowMode = pipShareLayout
    ? 'filmstrip'
    : 'call';
  /** PiP size for the share layout (also used to open the PiP in the share click). */
  const filmstripPipWindowSize = React.useMemo(
    () =>
      clampCallDocumentPipWindowSize(
        {
          width: CALL_DOCUMENT_PIP_FILMSTRIP_WIDTH,
          height: resolveScreenshareDockHeight({
            participantCount: screenshareFilmstripParticipantCount,
            documentPip: true,
            showBanner: screenshareTabAudioMissing,
            compactBanner: true,
            dockWidth: CALL_DOCUMENT_PIP_FILMSTRIP_WIDTH,
            viewportMaxHeight: resolveCallDocumentPipViewportMaxHeight(),
          }),
        },
        'filmstrip',
      ),
    [screenshareFilmstripParticipantCount, screenshareTabAudioMissing],
  );
  const documentPipWindowSize = React.useMemo(
    () =>
      documentPipWindowMode === 'filmstrip'
        ? filmstripPipWindowSize
        : clampCallDocumentPipWindowSize(
            {
              width: CALL_DOCUMENT_PIP_CALL.width,
              height: CALL_DOCUMENT_PIP_CALL.height,
            },
            'call',
          ),
    [documentPipWindowMode, filmstripPipWindowSize],
  );
  const {
    pipWindow: pipWindowRaw,
    isSupported: isDocumentPipSupportedRaw,
    isOpen: isDocumentPipOpenRaw,
    stylesReady: pipStylesReady,
    openPip,
    closePip,
  } = useCallDockDocumentPip(
    dockRef,
    documentPipWindowSize,
    documentPipWindowMode,
    { onBeforeClose: dockHost.returnToMain },
  );
  const pipWindow = CALL_DOCUMENT_PIP_ENABLED ? pipWindowRaw : null;
  useStablePortalHostFollowsPip(dockHost, pipWindow, pipStylesReady);
  const isDocumentPipSupported =
    CALL_DOCUMENT_PIP_ENABLED && isDocumentPipSupportedRaw;
  const isDocumentPipOpen = CALL_DOCUMENT_PIP_ENABLED && isDocumentPipOpenRaw;
  /** Where "Full screen" was entered from, so leaving it goes back there (#2740). */
  const fullscreenReturnRef = React.useRef<'docked' | 'maximized'>('docked');
  const returnFromBrowserFullscreen = React.useCallback(() => {
    if (fullscreenReturnRef.current !== 'docked') return;
    setGeometry((prev) => clampDockGeometry(prev));
    setDockMode(lastNonFullscreenModeRef.current);
  }, [setDockMode]);
  /** #2740 M1: real fullscreen on top of the in-page maximized dock. */
  const {
    isSupported: browserFullscreenSupported,
    isActive: browserFullscreenActive,
    enter: enterBrowserFullscreen,
    exit: exitBrowserFullscreen,
  } = useCallBrowserFullscreen({
    rearmAllowed: dockMode === 'fullscreen' && showFloatingDock && !isMobile,
    /** E.g. the automatic PiP after a tab switch: armed again once it closes. */
    rearmPaused: isDocumentPipOpen,
    /** Esc or the browser's own exit control. */
    onMemberExit: returnFromBrowserFullscreen,
  });
  const callMediaActive =
    callState === 'connected' ||
    callState === 'connecting' ||
    callState === 'awaiting_media' ||
    callState === 'initializing';
  useCallDocumentKeepalive(callMediaActive, isDocumentPipOpen);
  /** #2740 M2: Chrome opens the PiP by itself when the member leaves the tab. */
  const autoPipSupported = useCallAutoPipSupported();
  useCallAutoPip({
    enabled:
      CALL_DOCUMENT_PIP_ENABLED &&
      autoPipSupported &&
      !isMobile &&
      showFloatingDock &&
      callMediaActive,
    onEnter: () => {
      /** "Hide PiP" / "move to docked" are kept until the member opens the PiP again. */
      if (pipDismissedRef.current) return;
      pipOpenedAutomaticallyRef.current = true;
      openPip().catch(() => {
        // Not allowed now: the call stays docked in the tab.
        pipOpenedAutomaticallyRef.current = false;
      });
    },
  });
  const currentUserId = client?.getUserId?.() ?? null;

  React.useEffect(() => {
    /** Also migrates the pre-#2597 full-view share layout key, once. */
    setLayoutChoice(readCallLayoutChoices());
    setCompactLayoutChoice(readCallLayoutChoices(undefined, 'compact'));
  }, []);

  const onCameraLayoutChange = React.useCallback(
    (scope: CallLayoutScope, id: CallCameraLayoutId) => {
      persistCallLayoutChoice('camera', id, undefined, scope);
      (scope === 'compact' ? setCompactLayoutChoice : setLayoutChoice)(
        (prev) => ({ ...prev, camera: id }),
      );
      bumpLayoutSelectionNonce();
    },
    [],
  );

  const onShareLayoutChange = React.useCallback(
    (scope: CallLayoutScope, id: CallShareLayoutId) => {
      persistCallLayoutChoice('share', id, undefined, scope);
      (scope === 'compact' ? setCompactLayoutChoice : setLayoutChoice)(
        (prev) => ({ ...prev, share: id }),
      );
      bumpLayoutSelectionNonce();
    },
    [],
  );

  React.useEffect(() => {
    setPaneSplit({
      sideBySide: readCallFullViewPaneSplit('sideBySide'),
      filmstrip: readCallFullViewPaneSplit('filmstrip'),
      speakerOnTop: readCallFullViewPaneSplit('speakerOnTop'),
    });
    setGeometry(clampDockGeometry(readDockGeometry()));
    setControlsPlacement(readCallControlsPlacement());
    setDockStorageHydrated(true);
  }, []);

  const onPaneSplitChange = React.useCallback(
    (which: CallFullViewPaneSplit, value: number) => {
      persistCallFullViewPaneSplit(which, value);
      setPaneSplit((prev) => ({ ...prev, [which]: value }));
    },
    [],
  );

  React.useEffect(() => {
    if (!dockStorageHydrated) return;
    const geometryToPersist = isScreensharing
      ? preScreenshareDockRef.current?.geometry
      : geometry;
    if (isScreensharing && !geometryToPersist) return;
    const clamped = clampDockGeometry(geometryToPersist ?? geometry);
    latestGeometryRef.current = clamped;
    if (persistTimeoutRef.current != null) {
      window.clearTimeout(persistTimeoutRef.current);
    }
    persistTimeoutRef.current = window.setTimeout(() => {
      persistDockGeometry(clamped);
      persistTimeoutRef.current = null;
    }, 180);
    return () => {
      if (persistTimeoutRef.current != null) {
        window.clearTimeout(persistTimeoutRef.current);
        persistTimeoutRef.current = null;
      }
    };
  }, [dockStorageHydrated, geometry, isScreensharing]);

  React.useEffect(() => {
    return () => {
      persistDockGeometry(clampDockGeometry(latestGeometryRef.current));
    };
  }, []);

  React.useEffect(() => {
    if (dockMode === 'fullscreen') return;
    const onResize = () => {
      setGeometry((prev) =>
        isScreensharing
          ? clampScreenshareDockGeometry(prev)
          : clampDockGeometry(prev),
      );
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [dockMode, isScreensharing]);

  React.useEffect(() => {
    if (!isMobile || !showFloatingDock || isDocumentPipOpen) return;
    if (dockMode === 'fullscreen') return;
    if (dockMode === 'thumbnail' || dockMode === 'expanded') {
      lastNonFullscreenModeRef.current = dockMode;
    }
    setDockMode('fullscreen');
  }, [dockMode, isDocumentPipOpen, isMobile, setDockMode, showFloatingDock]);

  React.useEffect(() => {
    if (dockMode === 'fullscreen') return;
    if (isScreensharing) {
      const preGeometry = preScreenshareDockRef.current?.geometry;
      if (preGeometry) {
        modeGeometryRef.current[dockMode] = clampDockGeometry(preGeometry);
      }
      return;
    }
    modeGeometryRef.current[dockMode] = clampDockGeometry(geometry);
  }, [dockMode, geometry, isScreensharing]);

  React.useEffect(() => {
    if (!showFloatingDock || isMobile) return;

    if (isScreensharing) {
      setGeometry((prev) => {
        if (!preScreenshareDockRef.current) {
          preScreenshareDockRef.current = {
            geometry: clampDockGeometry(prev),
            dockMode,
          };
        }
        if (isDocumentPipOpen) return prev;
        return resolveScreenshareDockGeometry(
          screenshareFilmstripParticipantCount,
          shareDockChoiceRef.current,
          sharePanelChromePx,
        );
      });
      if (dockMode === 'fullscreen') {
        setDockMode('thumbnail');
      }
      return;
    }

    shareDockChoiceRef.current = null;
    const saved = preScreenshareDockRef.current;
    preScreenshareDockRef.current = null;
    if (saved) {
      setGeometry(clampDockGeometry(saved.geometry));
      if (saved.dockMode !== dockMode) {
        setDockMode(saved.dockMode);
      }
      return;
    }

    if (isDocumentPipOpen) return;
  }, [
    dockMode,
    isDocumentPipOpen,
    isMobile,
    isScreensharing,
    screenshareFilmstripParticipantCount,
    setDockMode,
    showFloatingDock,
  ]);

  React.useEffect(() => {
    if (
      !showFloatingDock ||
      isMobile ||
      isDocumentPipOpen ||
      !isScreensharing
    ) {
      return;
    }
    setGeometry(
      resolveScreenshareDockGeometry(
        screenshareFilmstripParticipantCount,
        shareDockChoiceRef.current,
        sharePanelChromePx,
      ),
    );
  }, [
    isDocumentPipOpen,
    isMobile,
    isScreensharing,
    screenshareFilmstripParticipantCount,
    sharePanelChromePx,
    showFloatingDock,
  ]);

  /**
   * #2597: a share that ends mid-drag (or mid-resize) must not leave the gesture running on the
   * restored dock; the panel's measured chrome goes with the panel.
   */
  const wasScreensharingRef = React.useRef(isScreensharing);
  React.useEffect(() => {
    if (wasScreensharingRef.current && !isScreensharing) {
      dragRef.current = null;
      resizeRef.current = null;
      setIsDragging(false);
      setIsResizing(false);
      setSharePanelChromePx(null);
    }
    wasScreensharingRef.current = isScreensharing;
  }, [isScreensharing]);

  /** The call-start PiP is tried once per call (not again after a later close). */
  const callStartPipTriedRef = React.useRef(false);
  /** Our own code or button closed the PiP: it already set `pipDismissedRef`. */
  const pipClosedByUsRef = React.useRef(false);
  /** The share attempt whose PiP may still be closed; cleared when any PiP closes. */
  const sharePipAttemptRef = React.useRef<object | null>(null);
  /** This browser refused a share after the PiP took the click (see below). */
  const sharePickerNeedsClickRef = React.useRef(false);
  /** When the main page last became visible (Chrome closes the automatic PiP then). */
  const pageVisibleSinceRef = React.useRef<number | null>(null);

  /** PiP dismissal doesn't persist across calls — "no persisted preference" (decision #1). */
  React.useEffect(() => {
    if (!showFloatingDock) {
      pipDismissedRef.current = false;
      callStartPipTriedRef.current = false;
      /** The PiP closed with the call: a pending share cleanup must not touch the next call. */
      sharePipAttemptRef.current = null;
      setSharePipStarting(false);
    }
  }, [showFloatingDock]);

  React.useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => {
      pageVisibleSinceRef.current =
        document.visibilityState === 'visible' ? Date.now() : null;
    };
    onVisibility();
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const prevDocumentPipOpenRef = React.useRef(false);
  React.useEffect(() => {
    if (
      showFloatingDock &&
      prevDocumentPipOpenRef.current &&
      !isDocumentPipOpen
    ) {
      /** A share attempt's delayed cleanup must not close a later PiP. */
      sharePipAttemptRef.current = null;
      /** And the next PiP opens in the normal layout unless a share is running. */
      setSharePipStarting(false);
      const openedAutomatically = pipOpenedAutomaticallyRef.current;
      pipOpenedAutomaticallyRef.current = false;
      if (pipClosedByUsRef.current) {
        pipClosedByUsRef.current = false;
      } else {
        /**
         * The browser's own close control is a dismissal; Chrome closing the
         * automatic PiP because the member came back to the tab is not (#2740 M2).
         */
        pipDismissedRef.current =
          classifyCallPipClose({
            closedAt: Date.now(),
            openedAutomatically,
            pageVisible:
              typeof document !== 'undefined' &&
              document.visibilityState === 'visible',
            pageVisibleSince: pageVisibleSinceRef.current,
          }) === 'dismissed';
      }
    }
    prevDocumentPipOpenRef.current = isDocumentPipOpen;
  }, [isDocumentPipOpen, showFloatingDock]);

  /**
   * Default to popped-out whenever a call is active and PiP is supported (decision #1)
   * — not screenshare-triggered. Fires once per call: once `isDocumentPipOpen` flips
   * true the condition below goes false, so this can't loop or re-open after an
   * explicit un-pop (`pipDismissedRef`).
   */
  React.useEffect(() => {
    if (
      !CALL_DOCUMENT_PIP_ENABLED ||
      isMobile ||
      !isDocumentPipSupported ||
      isDocumentPipOpen ||
      !showFloatingDock ||
      pipDismissedRef.current ||
      callStartPipTriedRef.current
    ) {
      return;
    }
    callStartPipTriedRef.current = true;
    /** #2740 M2: where automatic PiP is available the call starts docked instead. */
    if (!shouldOpenPipOnCallStart({ autoPipSupported })) return;
    /**
     * Chrome requires transient user activation for `requestWindow()`. Auto-open here
     * runs on call start rather than directly inside a click, so it can be rejected
     * (`NotAllowedError`) — that's expected and falls back to the embedded dock; the
     * explicit pop-out button (always inside a click handler) is the reliable path.
     */
    pipOpenedAutomaticallyRef.current = false;
    openPip().catch(() => {
      // Falls back to the embedded floating dock — user can still pop out manually.
    });
  }, [
    autoPipSupported,
    isDocumentPipOpen,
    isDocumentPipSupported,
    isMobile,
    openPip,
    showFloatingDock,
  ]);

  React.useEffect(() => {
    if (!isDragging && !isResizing) return;
    /** The share panel has its own size limits (#2734). */
    const clampGeometry = isScreensharing
      ? clampScreenshareDockGeometry
      : clampDockGeometry;

    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (drag && e.pointerId === drag.pointerId) {
        setGeometry((prev) =>
          clampGeometry({
            ...prev,
            x: drag.startOffsetX + (e.clientX - drag.startX),
            y: drag.startOffsetY + (e.clientY - drag.startY),
          }),
        );
      }

      const resize = resizeRef.current;
      if (!resize || e.pointerId !== resize.pointerId) return;
      const dx = e.clientX - resize.startX;
      const dy = e.clientY - resize.startY;
      setGeometry(
        applyDockResize(
          resize.handle,
          resize.startGeometry,
          dx,
          dy,
          clampGeometry,
        ),
      );
    };

    const onEnd = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (drag && e.pointerId === drag.pointerId) {
        dragRef.current = null;
        setIsDragging(false);
      }
      const resize = resizeRef.current;
      const resized = resize != null && e.pointerId === resize.pointerId;
      if (resized) {
        resizeRef.current = null;
        setIsResizing(false);
      }
      setGeometry((prev) => {
        const next = snapDockGeometry(clampGeometry(prev));
        if (isScreensharing) {
          shareDockChoiceRef.current = {
            x: next.x,
            y: next.y,
            size: resized
              ? { width: next.width, height: next.height }
              : shareDockChoiceRef.current?.size ?? null,
          };
        }
        return next;
      });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  }, [isDragging, isResizing, isScreensharing]);

  const onDragStart = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (dockMode === 'fullscreen') return;
      const target = e.target as HTMLElement;
      if (target.closest('button,[data-no-dock-drag],[data-resize-handle]')) {
        return;
      }
      dragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startOffsetX: geometry.x,
        startOffsetY: geometry.y,
      };
      setIsDragging(true);
    },
    [dockMode, geometry.x, geometry.y],
  );

  const onResizeStart = React.useCallback(
    (handle: ResizeHandle) => (e: React.PointerEvent<HTMLDivElement>) => {
      if (dockMode === 'fullscreen') return;
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      resizeRef.current = {
        pointerId: e.pointerId,
        handle,
        startX: e.clientX,
        startY: e.clientY,
        startGeometry: geometry,
      };
      setIsResizing(true);
    },
    [dockMode, geometry],
  );

  /** Maximize inside the page: the whole window except the app's nav bar. */
  const onMaximizeDock = React.useCallback(() => {
    if (dockMode === 'thumbnail' || dockMode === 'expanded') {
      lastNonFullscreenModeRef.current = dockMode;
    }
    setDockMode('fullscreen');
  }, [dockMode, setDockMode]);

  /** Back to the floating dock at the size the member left it (no preset sizes). */
  const onRestoreDock = React.useCallback(() => {
    exitBrowserFullscreen();
    setGeometry((prev) => clampDockGeometry(prev));
    setDockMode(lastNonFullscreenModeRef.current);
  }, [exitBrowserFullscreen, setDockMode]);

  /** Browser fullscreen (Fullscreen API) from the dock or from the maximized view. */
  const onEnterScreenFullscreen = React.useCallback(() => {
    if (dockMode === 'fullscreen') {
      fullscreenReturnRef.current = 'maximized';
    } else {
      fullscreenReturnRef.current = 'docked';
      lastNonFullscreenModeRef.current = dockMode;
      setDockMode('fullscreen');
    }
    /** Same click: `requestFullscreen` needs the user activation. */
    void enterBrowserFullscreen().then((entered) => {
      if (!entered) returnFromBrowserFullscreen();
    });
  }, [
    dockMode,
    enterBrowserFullscreen,
    returnFromBrowserFullscreen,
    setDockMode,
  ]);

  const onExitScreenFullscreen = React.useCallback(() => {
    exitBrowserFullscreen();
    returnFromBrowserFullscreen();
  }, [exitBrowserFullscreen, returnFromBrowserFullscreen]);

  /** Leaving the maximized view (minimize, share start, PiP, call end) leaves browser fullscreen too. */
  React.useEffect(() => {
    if (!browserFullscreenActive) return;
    if (
      shouldKeepCallBrowserFullscreen({
        dockMaximized: dockMode === 'fullscreen',
        inDocumentPip: isDocumentPipOpen,
        callVisible: showFloatingDock,
      })
    ) {
      return;
    }
    exitBrowserFullscreen();
    /** Full screen -> PiP: when the PiP closes, show the view full screen started from. */
    if (isDocumentPipOpen) returnFromBrowserFullscreen();
  }, [
    browserFullscreenActive,
    dockMode,
    exitBrowserFullscreen,
    isDocumentPipOpen,
    returnFromBrowserFullscreen,
    showFloatingDock,
  ]);

  React.useEffect(() => {
    if (!showFloatingDock) {
      closePip();
    }
  }, [closePip, showFloatingDock]);

  /** Explicit pop-out / un-pop toggle (decision #2) — required regardless of auto-open,
   * since browsers mandate a user gesture to open Document PiP. */
  const onToggleDocumentPip = React.useCallback(() => {
    if (isDocumentPipOpen) {
      pipDismissedRef.current = true;
      pipClosedByUsRef.current = true;
      /**
       * #2740 M3: bring the call tab to the front, like the PiP "Space" button. The
       * click in the PiP is the user activation `focus()` needs (Chrome 123+).
       */
      window.focus();
      closePip();
      return;
    }
    pipDismissedRef.current = false;
    pipOpenedAutomaticallyRef.current = false;
    openPip().catch(() => {
      // Ignore open errors (e.g., NotAllowedError from browser)
    });
  }, [closePip, isDocumentPipOpen, openPip]);

  /**
   * #2740 M2: starting a share opens the PiP in the same click, before the browser's
   * share picker (the picker usually outlasts the click's activation, and a PiP that
   * opens while the picker is up dismisses it in Chrome). If no share starts
   * (cancelled, refused), the PiP opened for it closes again. A browser that needs
   * the click for the picker refuses the share (`isSharePickerNeedsClickError`):
   * the PiP then stays open so its own Share button (a fresh click) works, and
   * later share clicks start the share without opening the PiP first.
   */
  const isScreensharingRef = React.useRef(isScreensharing);
  React.useEffect(() => {
    isScreensharingRef.current = isScreensharing;
    if (isScreensharing) {
      setSharePipStarting(false);
      sharePipAttemptRef.current = null;
    }
  }, [isScreensharing]);
  const onStartScreenshareWithPip = React.useCallback(() => {
    const openForShare =
      CALL_DOCUMENT_PIP_ENABLED &&
      !isMobile &&
      isDocumentPipSupported &&
      !isDocumentPipOpen &&
      !isScreensharing &&
      !remoteScreenshareActive &&
      !sharePickerNeedsClickRef.current;
    if (!openForShare) {
      onStartScreenshare();
      return;
    }
    setSharePipStarting(true);
    pipDismissedRef.current = false;
    pipOpenedAutomaticallyRef.current = false;
    const attempt = {};
    sharePipAttemptRef.current = attempt;
    /** PiP first: `requestWindow` is reached synchronously, before the picker. */
    const pipOpened = openPip({
      mode: 'filmstrip',
      size: filmstripPipWindowSize,
    }).catch(() => false);
    const share = Promise.resolve(
      setScreensharingEnabled(true, {
        surfaceMode: 'browser',
        onStartError: (errorName) => {
          if (!isSharePickerNeedsClickError(errorName)) return;
          sharePickerNeedsClickRef.current = true;
          /** Keep this PiP: the member starts the share from its own button. */
          if (sharePipAttemptRef.current === attempt) {
            sharePipAttemptRef.current = null;
          }
          setSharePipStarting(false);
          /** Not a failure the member needs to read; runs after the hook sets it. */
          window.setTimeout(dismissScreenshareError, 0);
        },
      }),
    ).catch(() => undefined);
    void Promise.all([pipOpened, share]).then(([opened]) => {
      if (!opened) {
        /** Only if this attempt still owns the share layout (not a later call's). */
        if (sharePipAttemptRef.current === attempt) {
          sharePipAttemptRef.current = null;
          setSharePipStarting(false);
        }
        return;
      }
      /** The share state lands a moment after the call resolves. */
      window.setTimeout(() => {
        /** The member closed that PiP meanwhile (maybe opened another): leave it. */
        if (sharePipAttemptRef.current !== attempt) return;
        sharePipAttemptRef.current = null;
        if (isScreensharingRef.current) return;
        setSharePipStarting(false);
        pipClosedByUsRef.current = true;
        closePip();
      }, 1500);
    });
  }, [
    closePip,
    dismissScreenshareError,
    filmstripPipWindowSize,
    isDocumentPipOpen,
    isDocumentPipSupported,
    isMobile,
    isScreensharing,
    onStartScreenshare,
    openPip,
    remoteScreenshareActive,
    setScreensharingEnabled,
  ]);

  const locale = React.useMemo(
    () => pageLocale ?? getLocaleFromPath(pathname),
    [pageLocale, pathname],
  );
  const callSpaceSlug = React.useMemo(
    () => readCallSpaceSlug(pinnedCallSpaceSlug, activeSpaceSlug, activeRoomId),
    [activeRoomId, activeSpaceSlug, pinnedCallSpaceSlug],
  );
  /** #2857: the call's own space, whichever space is being browsed. */
  const spaceAccentStyles = useCallSpaceAccent(callSpaceSlug);
  const resolveMemberLabel = useCallMemberLabelResolver({
    roomId: activeRoomId,
    spaceSlug: callSpaceSlug,
    unknownMemberLabel: t('unknownMember'),
    useMembers,
  });
  const callSpaceHref = callSpaceSlug
    ? `/${locale}/dho/${callSpaceSlug}/coherence`
    : null;

  const onOpenCallSpace = React.useCallback(async () => {
    if (!callSpaceSlug || !activeRoomId?.trim()) return;

    /**
     * Deliberately doesn't close Document PiP: "go to the call's space" and
     * "stop floating the call" are independent actions — PiP is the whole
     * point while navigating elsewhere, including to the space itself.
     */
    window.focus();

    const normalizedPath = (pathname.split('?')[0] ?? '').replace(/\/$/, '');

    const signalTarget = await resolveSignalThreadByMatrixRoom(
      activeRoomId.trim(),
    );
    const isSpaceSignal =
      !!signalTarget && signalTarget.spaceSlug.trim() === callSpaceSlug.trim();
    if (signalTarget && isSpaceSignal) {
      openCoherenceChat(
        signalTarget.roomId,
        signalTarget.signalTitle,
        signalTarget.signalSlug,
        null,
        callSpaceSlug,
        {
          itemHref: signalDetailPath(
            locale,
            callSpaceSlug,
            signalTarget.signalSlug,
          ),
        },
      );
    }
    // A signal call goes to the signal's own page; any other call to the
    // Signals tab, as before.
    const destinationHref = (
      signalTarget && isSpaceSignal
        ? signalDetailPath(locale, callSpaceSlug, signalTarget.signalSlug)
        : `/${locale}/dho/${callSpaceSlug}/coherence`
    ).replace(/\/$/, '');

    openHumanChatPanel();

    if (normalizedPath !== destinationHref) {
      if (navigate) navigate(destinationHref);
      else router.push(destinationHref);
    }
  }, [
    activeRoomId,
    callSpaceSlug,
    locale,
    openCoherenceChat,
    navigate,
    openHumanChatPanel,
    pathname,
    router,
  ]);

  const callSwitchConfirmDialog = (
    <HumanChatPanelCallSwitchConfirmDialog
      open={Boolean(pendingRoomSwitchConfirm) || isRoomSwitchPending}
      busy={isRoomSwitchPending}
      onConfirm={() => {
        void confirmRoomSwitch();
      }}
      onCancel={cancelRoomSwitch}
    />
  );

  const callRefreshConfirmDialog = (
    <HumanChatPanelCallRefreshConfirmDialog
      open={Boolean(pendingRefreshDeviceConfirm)}
      onConfirm={confirmRefreshDevice}
      onCancel={cancelRefreshDevice}
    />
  );

  /**
   * #2862: every notice of the call window goes through one queue, called here (above the early
   * return) so it outlives page <-> PiP remounts. It is fed only while the dock can show it, so
   * nothing fades or piles up unseen.
   */
  const noticesVisible = showFloatingDock && activeRoomId != null;
  const noticesConnected = noticesVisible && callState === 'connected';
  const ownStatus = useLocalCallConnectionStatus();
  const connectionNotice = useCallConnectionNotice(
    noticesConnected ? ownStatus?.level ?? null : null,
    ownStatus?.reasons.includes('disconnected') ?? false,
    {
      lost: tCapture('callNoticeConnectionLost'),
      disconnected: tCapture('callNoticeConnectionDisconnected'),
      restored: tCapture('callNoticeConnectionRestored'),
    },
  );
  const [sessionReconnect, setSessionReconnect] = React.useState<
    'idle' | 'busy' | 'failed'
  >('idle');
  React.useEffect(() => {
    if (!sessionRefreshFailedDuringCall) setSessionReconnect('idle');
  }, [sessionRefreshFailedDuringCall]);
  /** The recording's starter as a readable name, never an id (#2856). */
  const captureActorId = captureConsent?.actorUserId?.trim() ?? '';
  const captureActorLabel =
    (captureActorId
      ? pickUserVisibleMemberLabel(
          captureActorId,
          resolveMemberLabel(captureActorId),
          captureConsent?.actor ?? '',
        )
      : captureConsent?.actor?.trim()) ||
    tCapture('callCaptureConsentActorFallback');
  /**
   * The card's wording is its identity in the queue, so a name that resolves after the card has
   * left must not raise it again. The name follows the latest label while the card waits or shows;
   * once it has left it stays frozen, until the person clicks the chip to see the card again.
   */
  const captureKey = captureConsent
    ? `${captureConsent.actorUserId} ${captureConsent.mode} ${captureConsent.isLocalInitiator}`
    : null;
  const captureCardRef = React.useRef<{
    key: string;
    label: string;
    shown: boolean;
    left: boolean;
  } | null>(null);
  if (captureKey == null) captureCardRef.current = null;
  else if (captureCardRef.current?.key !== captureKey) {
    captureCardRef.current = {
      key: captureKey,
      label: captureActorLabel,
      shown: false,
      left: false,
    };
  } else if (!captureCardRef.current.left) {
    captureCardRef.current.label = captureActorLabel;
  }
  const captureCardLabel = captureCardRef.current?.label ?? captureActorLabel;
  const raisedUserIds = React.useMemo(
    () => (raisedHands ?? []).map((entry) => entry.userId),
    [raisedHands],
  );
  const [raisedNames, setRaisedNames] = React.useState<
    Readonly<Record<string, string>>
  >({});
  const onRaisedName = React.useCallback(
    (userId: string, name: string) =>
      setRaisedNames((current) =>
        current[userId] === name ? current : { ...current, [userId]: name },
      ),
    [],
  );
  // A name is kept only while its hand is up: a later raise resolves it again.
  React.useEffect(() => {
    setRaisedNames((current) => {
      const kept = Object.entries(current).filter(([userId]) =>
        raisedUserIds.includes(userId),
      );
      return kept.length === Object.keys(current).length
        ? current
        : Object.fromEntries(kept);
    });
  }, [raisedUserIds]);
  const attention = useCallAttentionNotice({
    // The call itself, not the dock: the dock also stays up for an upload or the saved screen.
    inCall: callMediaActive,
    connected: noticesConnected,
    namesReady: raisedUserIds.every((userId) => userId in raisedNames),
    raised: raisedHands ?? NO_CALL_LINE,
    awaySuffix: tCapture('callAwaySuffix'),
    resolveName: (userId) =>
      raisedNames[userId] ?? tCapture('callCaptureConsentActorFallback'),
    title: tCapture('callRaisedHandsTitle'),
  });
  /** #2857: the name of the call's own space (the one the upload went to), never the browsed one. */
  const { space: savedCaptureSpace, isLoading: savedCaptureSpaceLoading } =
    useSpaceBySlug(savedCapture?.spaceSlug ?? '');
  const savedCaptureName = savedCaptureSpace?.title?.trim() || null;
  const savedCaptureWording = (saved: {
    kind: 'recording' | 'transcript';
    spaceName: string | null;
  }) => {
    const transcript = saved.kind === 'transcript';
    return saved.spaceName
      ? tCapture(
          transcript ? 'callNoticeTranscriptSaved' : 'callNoticeRecordingSaved',
          { space: saved.spaceName },
        )
      : tCapture(
          transcript
            ? 'callNoticeTranscriptSavedNoName'
            : 'callNoticeRecordingSavedNoName',
        );
  };
  const surfaceNotices = buildCallSurfaceNotices(
    {
      visible: noticesVisible,
      connected: noticesConnected,
      errorCode,
      onRetryCall: retryFromError,
      sessionExpired: sessionRefreshFailedDuringCall,
      sessionReconnect,
      onReconnectSession: () => {
        setSessionReconnect('busy');
        void refreshSession().then(
          (ok) => setSessionReconnect(ok ? 'idle' : 'failed'),
          () => setSessionReconnect('failed'),
        );
      },
      cameraAccessBlocked,
      cameraDeviceNotice,
      microphoneDeviceNotice,
      screenshareErrorCode,
      isScreensharing,
      screenshareTabAudioMissing,
      onRetryScreenshareWithTabAudio: () => {
        void retryScreenshareWithTabAudio();
      },
      capture: captureConsent
        ? {
            mode: captureConsent.mode,
            actorLabel: captureCardLabel,
            isLocalInitiator: captureConsent.isLocalInitiator,
          }
        : null,
      recordingStatus,
      recordingWarningCode: recordingWarning?.code ?? null,
      canRetryRecordingUpload,
      onRetryRecordingUpload: () => void retryRecordingUpload(),
      // Held back while the name loads, so the notice does not change its wording on screen.
      captureSaved:
        savedCapture && !savedCapture.afterCall && !savedCaptureSpaceLoading
          ? { kind: savedCapture.kind, spaceName: savedCaptureName }
          : null,
    },
    {
      camera: (notice) => {
        const device = () =>
          ('label' in notice && notice.label) ||
          tCapture(
            notice.kind === 'disconnected_switched'
              ? 'callCameraNoticeOtherCamera'
              : 'callCameraNoticeSelectedCamera',
          );
        switch (notice.kind) {
          case 'disconnected_switched':
            return {
              title: tCapture('callNoticeNowUsing', { device: device() }),
            };
          case 'disconnected_off':
            return {
              title: tCapture('callNoticeCameraDisconnected'),
              detail: tCapture('callNoticeCameraOffDetail'),
            };
          case 'switch_failed':
            return {
              title: tCapture('callNoticeSwitchFailed', { device: device() }),
              detail: tCapture('callNoticeInUseDetail'),
            };
          case 'switch_failed_off':
            return {
              title: tCapture('callNoticeSwitchFailed', { device: device() }),
              detail: tCapture('callNoticeCameraOffDetail'),
            };
        }
      },
      microphone: (notice) => {
        const device = () =>
          ('label' in notice && notice.label) ||
          tCapture(
            notice.kind === 'disconnected_switched'
              ? 'callMicrophoneNoticeOtherMicrophone'
              : 'callMicrophoneNoticeSelectedMicrophone',
          );
        switch (notice.kind) {
          case 'disconnected_switched':
            return {
              title: tCapture('callNoticeNowUsing', { device: device() }),
            };
          case 'disconnected_muted':
            return {
              title: tCapture('callNoticeMicrophoneDisconnected'),
              detail: tCapture('callNoticeMicrophoneMutedDetail'),
            };
          case 'switch_failed':
            return {
              title: tCapture('callNoticeSwitchFailed', { device: device() }),
              detail: tCapture('callNoticeInUseDetail'),
            };
          case 'switch_failed_muted':
            return {
              title: tCapture('callNoticeSwitchFailed', { device: device() }),
              detail: tCapture('callNoticeMicrophoneMutedDetail'),
            };
        }
      },
      screenshareError: {
        title: tCapture('callNoticeShareFailed'),
        detail: tCapture('callNoticeShareFailedDetail'),
      },
      screenshareBlocked: {
        title: tCapture('callNoticeShareBlocked'),
        detail: tCapture('callNoticeShareBlockedDetail'),
      },
      cameraBlocked: {
        title: tCapture('callNoticeCameraBlocked'),
        detail: tCapture('callNoticeShareBlockedDetail'),
      },
      tabAudioTitle: tCapture('callNoticeTabAudioTitle'),
      tabAudioDetail: tCapture('callNoticeTabAudioDetail'),
      tabAudioRetry: tCapture('callNoticeTabAudioAction'),
      callError: (code) => {
        switch (code) {
          case 'PERMISSION_DENIED':
            return {
              title: tCapture('callNoticeCallErrorPermission'),
              detail: tCapture('callNoticeCallErrorPermissionDetail'),
            };
          case 'DEVICE_NOT_FOUND':
            return {
              title: tCapture('callNoticeCallErrorNoDevice'),
              detail: tCapture('callNoticeCallErrorNoDeviceDetail'),
            };
          case 'NOT_READY':
          case 'NO_CLIENT':
            return {
              title: tCapture('callNoticeCallErrorNotReady'),
              detail: tCapture('callNoticeCallErrorNotReadyDetail'),
            };
          case 'NO_ROOM':
            return { title: tCapture('callNoticeCallErrorNoRoom') };
          case 'CONNECT_STALL':
          case 'WEBRTC_FAILED':
            return {
              title: tCapture('callNoticeCallErrorConnect'),
              detail: tCapture('callNoticeCallErrorConnectDetail'),
            };
          default:
            return { title: tCapture('callNoticeCallErrorGeneric') };
        }
      },
      retry: tCapture('callErrorRetry'),
      sessionExpired: {
        title: tCapture('callNoticeSessionExpired'),
        detail: tCapture('callNoticeSessionExpiredDetail'),
      },
      sessionReconnectFailed: tCapture('callNoticeSessionReconnectFailed'),
      reconnect: tCapture('callNoticeReconnect'),
      recording: (capture) => {
        const transcript = capture.mode === 'transcript_only';
        return {
          title: capture.isLocalInitiator
            ? tCapture(
                transcript
                  ? 'callNoticeTranscribingLocal'
                  : 'callNoticeRecordingLocal',
              )
            : tCapture(
                transcript
                  ? 'callNoticeTranscribingRemote'
                  : 'callNoticeRecordingRemote',
                { actor: capture.actorLabel },
              ),
          detail: tCapture('callNoticeRecordingDetail'),
        };
      },
      recordingLimit: (code) => ({
        title: tCapture(
          code === 'duration_warn'
            ? 'callNoticeRecordingLimitWarn'
            : code === 'duration_critical'
            ? 'callNoticeRecordingLimitCritical'
            : code === 'size_warn'
            ? 'callNoticeRecordingSizeWarn'
            : 'callNoticeRecordingSizeCritical',
        ),
        detail: tCapture('callNoticeRecordingLimitDetail'),
      }),
      recordingSaving: tCapture('callNoticeRecordingSaving'),
      recordingSaveFailed: tCapture('callNoticeRecordingSaveFailed'),
      retryUpload: tCapture('callCaptureRetryUpload'),
      captureSaved: savedCaptureWording,
    },
  );
  const noticeSources = {
    dismissCamera: dismissCameraDeviceNotice,
    dismissMicrophone: dismissMicrophoneDeviceNotice,
    dismissShareError: dismissScreenshareError,
    dismissTabAudio: dismissScreenshareTabAudioHint,
    dismissCameraBlocked: dismissCameraAccessBlocked,
    dismissCallError,
    dismissCaptureSaved: dismissSavedCapture,
  };
  /** A notice that faded also clears its source, so the same event can show it again. */
  const noticeQueue = useCallNoticeQueue(
    [
      ...surfaceNotices,
      ...(attention.notice ? [attention.notice] : []),
      ...(connectionNotice.notice ? [connectionNotice.notice] : []),
    ],
    {
      onExpire: (id) => {
        attention.onGone(id);
        dismissCallSurfaceNoticeSource(id, noticeSources);
        connectionNotice.onExpire(id);
      },
    },
  );
  // Whether the recording card has been on screen and left again (see `captureCardRef`).
  if (captureCardRef.current) {
    if (noticeQueue.notice?.id === CALL_NOTICE_ID_RECORDING) {
      captureCardRef.current.shown = true;
    } else if (captureCardRef.current.shown) {
      captureCardRef.current.left = true;
    }
  }
  const showRecordingDetails = () => {
    if (captureCardRef.current) {
      captureCardRef.current.shown = false;
      captureCardRef.current.left = false;
    }
    noticeQueue.reshow(CALL_NOTICE_ID_RECORDING);
  };
  /** Closing a notice also clears its source, so the state does not linger behind the card. */
  const noticeView = {
    ...noticeQueue,
    dismiss: (id: string) => {
      noticeQueue.dismiss(id);
      attention.onGone(id);
      dismissCallSurfaceNoticeSource(id, noticeSources);
      connectionNotice.onExpire(id);
    },
  };

  // After leaving, the page may have no room of its own: the confirmation keeps the call's.
  const dockRoomId = activeRoomId || savedCapture?.roomId || null;
  if (!showFloatingDock || !dockRoomId) {
    return (
      <>
        {callSwitchConfirmDialog}
        {callRefreshConfirmDialog}
      </>
    );
  }

  const outOfCall =
    callState !== 'connected' &&
    callState !== 'connecting' &&
    callState !== 'awaiting_media' &&
    callState !== 'initializing';
  /** #2857: the call has ended and its recording was stored; shown for a moment before closing. */
  const captureSavedFinal =
    savedCapture?.afterCall === true &&
    recordingStatus === 'idle' &&
    outOfCall &&
    callState !== 'disconnecting';
  const captureUploadFinalizing =
    (recordingStatus === 'uploading' && outOfCall) || captureSavedFinal;
  /** Where the host really is: the PiP layout applies only once the dock has moved there. */
  const inDocumentPip = dockHost.hostInPip;
  const dockCompact = inDocumentPip;
  const modeIsFullscreen = dockMode === 'fullscreen' && !inDocumentPip;
  /** The page is in browser fullscreen: the dock covers the whole screen. */
  const screenIsFullscreen = modeIsFullscreen && browserFullscreenActive;
  const containerStyle: React.CSSProperties = inDocumentPip
    ? { width: '100%', height: '100%' }
    : screenIsFullscreen
    ? { left: 0, right: 0, top: 0, bottom: 0 }
    : modeIsFullscreen
    ? /** Phone: edge to edge (the surface keeps clear of the safe areas). */
      {
        left: isMobile ? 0 : 16,
        right: isMobile ? 0 : 16,
        top: isMobile ? 0 : 72,
        bottom: isMobile ? 0 : 16,
      }
    : {
        width: geometry.width,
        height: geometry.height,
        /** Avoid `transform` on the dock root — Safari/iOS WebRTC video fails to paint inside transformed ancestors. */
        right: DOCK_MARGIN_PX - geometry.x,
        bottom: DOCK_MARGIN_PX - geometry.y,
        /**
         * The react/audio/capture dropdowns float above the toolbar and cap
         * their own height against the *viewport*, which is much taller
         * than this floating widget itself — so a tall menu (e.g. the full
         * emoji picker) can extend past the dock's own box and get clipped
         * by its `overflow-hidden` with no way to scroll to the rest.
         * Expose the dock's actual height so those menus can bound
         * themselves against it instead. 72px is a rough allowance for the
         * toolbar row + margins below the menu.
         */
        ['--hypha-call-dock-popover-max-h' as string]: `${Math.max(
          140,
          geometry.height - 72,
        )}px`,
      };

  const onToggleMic = () => {
    void setMicrophoneMuted(!isMicrophoneMuted);
  };

  const onToggleCamera = () => {
    void setCameraMuted(!isLocalVideoMuted);
  };

  const onVoiceProcessingPresetChange = (
    preset: 'standard' | 'voice_isolation' | 'music',
  ) => {
    void setVoiceProcessingPreset(preset);
  };
  const backgroundEffectControl = toCallBackgroundEffectControl({
    backgroundEffect,
    setBackgroundEffect,
    backgroundEffectStatus,
    backgroundEffectSlow,
    backgroundEffectSupported,
    spaceBackgroundImage,
    callSpaceLogoUrl,
    backgroundUploads,
    onBackgroundMenuOpen,
  });
  const cameraDeviceControl = toCallCameraDeviceControl({
    cameraDevices,
    selectedCameraDeviceId,
    cameraSwitching,
    setCameraDevice,
    refreshCameraDevices,
  });
  const microphoneDeviceControl = toCallMicrophoneDeviceControl({
    microphoneDevices,
    selectedMicrophoneDeviceId,
    microphoneSwitching,
    setMicrophoneDevice,
    refreshMicrophoneDevices,
  });
  const speakerDeviceControl = toCallSpeakerDeviceControl({
    speakerSelectionSupported,
    speakerDevices,
    selectedSpeakerDeviceId,
    setSpeakerDevice,
    refreshSpeakerDevices,
  });
  const onCapturePreferenceChange = (
    mode: Exclude<SpaceGroupCallCaptureMode, 'none'>,
  ) => {
    setCapturePreference(mode);
  };
  const onStartCaptureWithMode = (
    mode?: Exclude<SpaceGroupCallCaptureMode, 'none'>,
  ) => {
    startCapture(mode);
  };
  const onPauseCapture = () => {
    pauseCapture();
  };
  const onResumeCapture = () => {
    resumeCapture();
  };
  const onStopCapture = () => {
    stopCapture();
  };
  /** Own share: the stage shows the participants only, so the camera layouts apply. */
  const layoutPickerMode: 'camera' | 'share' =
    remoteScreenshareActive && !isScreensharing ? 'share' : 'camera';
  /** #2597: which window the call surface is in (sizes, placement, auto-hide). */
  const surfaceMode: CallSurfaceMode =
    isScreensharing && (inDocumentPip || !isMobile)
      ? 'sharePanel'
      : inDocumentPip
      ? 'pip'
      : isMobile
      ? 'phone'
      : screenIsFullscreen
      ? 'fullscreen'
      : modeIsFullscreen
      ? 'max'
      : 'dock';
  const surfaceNoticeDensity =
    surfaceMode === 'pip' || inDocumentPip
      ? 'pip'
      : surfaceMode === 'phone'
      ? 'phone'
      : surfaceMode === 'max' || surfaceMode === 'fullscreen'
      ? 'large'
      : 'default';
  const surfaceIsLarge = surfaceMode === 'max' || surfaceMode === 'fullscreen';
  const layoutScope: CallLayoutScope = surfaceIsLarge ? 'large' : 'compact';
  const windowLayoutChoice = surfaceIsLarge
    ? layoutChoice
    : compactLayoutChoice;
  const lockStagePointerEvents =
    !isScreensharing && !inDocumentPip && !isTouchDock;

  const headerButton = callSurfaceHeaderButtonClass(inDocumentPip);
  const headerIcon = inDocumentPip ? 'h-3 w-3' : 'h-3.5 w-3.5';
  const surfaceHeader = (
    <CallSurfaceHeader
      title={t('callTitle', { count: roomGroupCallDeviceCount })}
      compact={inDocumentPip}
      safeAreaTop={surfaceMode === 'phone'}
      draggable={!inDocumentPip && !modeIsFullscreen && !isTouchDock}
      onDragStart={
        !inDocumentPip && !isTouchDock && !modeIsFullscreen
          ? onDragStart
          : undefined
      }
      actions={
        <>
          {/* #2863: own connection status, left of the window buttons (alone on a phone). */}
          <CallOwnStatusIndicator
            variant={inDocumentPip ? 'pip' : isTouchDock ? 'touch' : 'default'}
            withDivider={!isMobile}
            change={ownStatusChange}
          />
          {/* The space would open behind the maximized call, out of sight. */}
          {showSpaceButton &&
          callSpaceHref &&
          (inDocumentPip || (!isMobile && !modeIsFullscreen)) ? (
            <button
              type="button"
              data-no-dock-drag
              onClick={() => {
                void onOpenCallSpace();
              }}
              className={headerButton}
              aria-label={t('openSpaceLabel')}
              title={t('openSpaceLabel')}
            >
              <ArrowUpRight className={cn(headerIcon, 'shrink-0')} />
              <span className="max-w-[4.5rem] truncate">
                {t('spaceButton')}
              </span>
            </button>
          ) : null}
          {inDocumentPip ? (
            <button
              type="button"
              data-no-dock-drag
              onClick={onToggleDocumentPip}
              className={headerButton}
              aria-label={t('closeFloatingWindowLabel')}
              title={t('closeFloatingWindowLabel')}
            >
              <AppWindow className={headerIcon} />
            </button>
          ) : null}
          {!inDocumentPip &&
          !isMobile &&
          isDocumentPipSupported &&
          !isDocumentPipOpen ? (
            <button
              type="button"
              data-no-dock-drag
              data-call-fullscreen-rearm-skip
              onClick={onToggleDocumentPip}
              className={headerButton}
              aria-label={t('openFloatingWindowLabel')}
              title={t('openFloatingWindowLabel')}
            >
              <AppWindow className={headerIcon} />
            </button>
          ) : null}
          {!inDocumentPip &&
          !isMobile &&
          !isScreensharing &&
          !isDocumentPipOpen ? (
            <>
              {modeIsFullscreen ? (
                <button
                  type="button"
                  data-no-dock-drag
                  data-call-fullscreen-rearm-skip
                  onClick={onRestoreDock}
                  className={headerButton}
                  aria-label={t('minimizeLabel')}
                  title={t('minimizeLabel')}
                >
                  <Minimize2 className={headerIcon} />
                </button>
              ) : (
                <button
                  type="button"
                  data-no-dock-drag
                  data-call-fullscreen-rearm-skip
                  onClick={onMaximizeDock}
                  className={headerButton}
                  aria-label={t('expandLabel')}
                  title={t('expandLabel')}
                >
                  <Maximize2 className={headerIcon} />
                </button>
              )}
              {browserFullscreenSupported ? (
                <button
                  type="button"
                  data-no-dock-drag
                  data-call-fullscreen-rearm-skip
                  onClick={
                    screenIsFullscreen
                      ? onExitScreenFullscreen
                      : onEnterScreenFullscreen
                  }
                  className={headerButton}
                  aria-label={
                    screenIsFullscreen
                      ? t('exitFullscreenLabel')
                      : t('fullscreenLabel')
                  }
                  title={
                    screenIsFullscreen
                      ? t('exitFullscreenLabel')
                      : t('fullscreenLabel')
                  }
                >
                  {screenIsFullscreen ? (
                    <Minimize className={headerIcon} />
                  ) : (
                    <Fullscreen className={headerIcon} />
                  )}
                </button>
              ) : null}
            </>
          ) : null}
        </>
      }
    />
  );

  /** The upload-finalizing error line; every notice is in the notice slot. */
  const surfaceBanners =
    captureUploadFinalizing && recordingError?.trim() ? (
      <p
        className={cn(
          'bg-black/55 px-3 py-1.5 text-[11px] backdrop-blur-md',
          callAccentAlertText,
        )}
      >
        {recordingError}
      </p>
    ) : null;

  const surfaceControls: CallSurfaceControlsProps | null =
    captureUploadFinalizing
      ? null
      : {
          callState,
          isMicrophoneMuted,
          isLocalVideoMuted,
          isScreensharing,
          remoteScreenshareActive,
          onToggleMic,
          onToggleCamera,
          onStartScreenshare: onStartScreenshareWithPip,
          onStopScreenshare,
          voiceProcessingPreset,
          onVoiceProcessingPresetChange,
          backgroundEffect: backgroundEffectControl,
          cameraDevice: cameraDeviceControl,
          microphoneDevice: microphoneDeviceControl,
          speakerDevice: speakerDeviceControl,
          unsupportedVoiceProcessingConstraints,
          captureMode,
          capturePreference,
          capturePreferenceSelected,
          onCapturePreferenceChange,
          onStartCapture: onStartCaptureWithMode,
          onPauseCapture,
          onResumeCapture,
          onStopCapture,
          recordingStatus,
          recordingError,
          recordingWarning,
          canRetryRecordingUpload,
          onRetryRecordingUpload: () => void retryRecordingUpload(),
          captureAvailable,
          onLeave: () => {
            void leave();
          },
          canSendCallReactions,
          localHandRaised,
          localAway,
          localMood,
          localEmojiCapped,
          onSendReaction: sendReaction,
          onSendMood: sendMood,
          onToggleRaiseHand: toggleRaiseHand,
          onToggleAway: toggleAway,
          controlsMode: isScreensharing ? 'screenshare_essential' : 'full',
        };

  const dockContent = (
    <div
      ref={dockRef}
      data-testid="global-call-dock"
      data-hypha-call-dock
      className={cn(
        inDocumentPip
          ? 'relative flex h-full w-full min-h-0 min-w-0 select-none flex-col overflow-hidden bg-[color:var(--hypha-ink,#040404)]'
          : cn(
              'fixed z-[130] flex select-none flex-col border border-black/25 bg-[color:var(--hypha-ink,#040404)] shadow-2xl dark:border-white/12',
              'min-h-0 min-w-0 overflow-hidden',
              !isMobile && !modeIsFullscreen && !isScreensharing
                ? 'min-h-[320px] min-w-[480px]'
                : '',
            ),
        screenIsFullscreen || surfaceMode === 'phone' ? 'border-0' : '',
      )}
      style={{ ...spaceAccentStyles, ...containerStyle }}
    >
      {raisedUserIds.map((userId) => (
        <CallAttentionNameResolver
          key={userId}
          userId={userId}
          room={client?.getRoom(dockRoomId) ?? null}
          resolveMemberLabel={resolveMemberLabel}
          fallback={tCapture('callCaptureConsentActorFallback')}
          onName={onRaisedName}
        />
      ))}
      <CallSurface
        mode={surfaceMode}
        inPip={inDocumentPip}
        coarsePointer={isTouchDock}
        lockStagePointer={lockStagePointerEvents}
        header={surfaceHeader}
        banners={surfaceBanners}
        notices={
          <CallNoticeSlot view={noticeView} density={surfaceNoticeDensity} />
        }
        noticesActive={noticeView.notice != null}
        controls={surfaceControls}
        placement={controlsPlacement}
        onPlacementChange={onControlsPlacementChange}
        holdChromeVisible={noticeView.holdsControls}
        topChips={
          callState === 'connected' &&
          (captureConsent || raisedUserIds.length > 0) ? (
            <>
              <CallAttentionChip
                count={raisedUserIds.length}
                onShowDetails={attention.announce}
                density={
                  surfaceNoticeDensity === 'large'
                    ? 'default'
                    : surfaceNoticeDensity
                }
              />
              {captureConsent ? (
                <CallRecordingChip
                  paused={captureConsent.paused}
                  onShowDetails={showRecordingDetails}
                  density={
                    surfaceNoticeDensity === 'large'
                      ? 'default'
                      : surfaceNoticeDensity
                  }
                  timeLeft={
                    surfaceNoticeDensity === 'phone' ||
                    surfaceNoticeDensity === 'pip' ||
                    !recordingWarning ||
                    !recordingWarning.code.startsWith('duration')
                      ? undefined
                      : tCapture('callRecordingChipEndsIn', {
                          minutes: recordingWarning.remainingMinutes,
                        })
                  }
                />
              ) : null}
            </>
          ) : undefined
        }
        wakeKey={ownStatusChange?.seq ?? 0}
        onChromeHeightChange={onSharePanelChromeHeight}
        layoutControl={
          /** Every window but the own-share panel (its stage shows the participants only). */
          surfaceMode !== 'sharePanel'
            ? ({ triggerClassName, side, pip }) =>
                layoutPickerMode === 'share' ? (
                  <HumanChatPanelCallLayoutMenu
                    mode="share"
                    scope={layoutScope}
                    value={windowLayoutChoice.share}
                    onValueChange={(id) => onShareLayoutChange(layoutScope, id)}
                    triggerClassName={triggerClassName}
                    side={side}
                    pip={pip}
                  />
                ) : (
                  <HumanChatPanelCallLayoutMenu
                    mode="camera"
                    scope={layoutScope}
                    value={windowLayoutChoice.camera}
                    onValueChange={(id) =>
                      onCameraLayoutChange(layoutScope, id)
                    }
                    triggerClassName={triggerClassName}
                    side={side}
                    pip={pip}
                  />
                )
            : undefined
        }
        stageOverride={
          captureSavedFinal && savedCapture ? (
            <div
              role="status"
              data-call-capture-saved=""
              className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 px-4 py-6 text-center"
            >
              <CheckCircle2 aria-hidden className="h-6 w-6 text-emerald-400" />
              <p className="text-sm text-white">
                {savedCaptureWording({
                  kind: savedCapture.kind,
                  // While the name loads, the generic wording: the screen is never empty.
                  spaceName: savedCaptureSpaceLoading ? null : savedCaptureName,
                })}
              </p>
              <button
                type="button"
                data-call-interactive=""
                onClick={dismissSavedCapture}
                aria-label={tCapture('callNoticeDismiss')}
                title={tCapture('callNoticeDismiss')}
                className="pointer-events-auto inline-flex h-[44px] w-[44px] items-center justify-center rounded-full text-white/70 outline-none hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <X aria-hidden className="h-5 w-5" />
              </button>
            </div>
          ) : captureUploadFinalizing ? (
            <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 px-4 py-6 text-center">
              <Loader2 className="h-5 w-5 animate-spin text-white/70 motion-reduce:animate-none" />
              <p className="text-sm text-white/70">
                {tCapture('callCaptureStatusSaving')}
              </p>
            </div>
          ) : undefined
        }
        stage={{
          client,
          roomId: dockRoomId,
          liveKitRoom: room,
          callKind,
          isLocalVideoMuted,
          isMicrophoneMuted,
          isScreensharing,
          callState,
          feedVersion,
          activeSpeakerKey,
          currentUserId,
          inCallUserIds: inCallUserIdsForRoster,
          remoteMediaStall,
          currentUserProfileAvatarUrl: me?.avatarUrl ?? null,
          resolveMemberLabel,
          panelMobileLayout: isTouchDock,
          layoutChoice: windowLayoutChoice,
          layoutSelectionNonce,
          fullViewPaneSplit: paneSplit,
          onFullViewPaneSplitChange: onPaneSplitChange,
          getTileReactions,
          isAttentionShown,
          getAttentionOrder,
          isAway,
          reactionsVersion,
          getCallEnergy,
        }}
      />

      {!modeIsFullscreen && !inDocumentPip && !isTouchDock && (
        <>
          <DockResizeHandle
            handle="top-left"
            ariaLabel={t('resizeTopLeftLabel')}
            onResizeStart={onResizeStart}
          />
          <DockResizeHandle
            handle="top"
            ariaLabel={t('resizeTopLabel')}
            onResizeStart={onResizeStart}
          />
          <DockResizeHandle
            handle="top-right"
            ariaLabel={t('resizeTopRightLabel')}
            onResizeStart={onResizeStart}
          />
          <DockResizeHandle
            handle="right"
            ariaLabel={t('resizeRightLabel')}
            onResizeStart={onResizeStart}
          />
          <DockResizeHandle
            handle="bottom-left"
            ariaLabel={t('resizeBottomLeftLabel')}
            onResizeStart={onResizeStart}
          />
          <DockResizeHandle
            handle="bottom-right"
            ariaLabel={t('resizeBottomRightLabel')}
            onResizeStart={onResizeStart}
          />
          <DockResizeHandle
            handle="left"
            ariaLabel={t('resizeLeftLabel')}
            onResizeStart={onResizeStart}
          />
        </>
      )}
    </div>
  );

  const screenshareTakeoverDialog = (
    <HumanChatPanelScreenshareTakeoverDialog
      incoming={screenshareTakeoverIncoming}
      pending={Boolean(screenshareTakeoverPendingId)}
      denied={screenshareTakeoverDenied}
      onApprove={(request) => {
        void approveScreenshareTakeover(request);
      }}
      onDeny={(request) => {
        void denyScreenshareTakeover(request);
      }}
      onCancelPending={() => {
        void cancelScreenshareTakeoverRequest();
      }}
      onDismissDenied={dismissScreenshareTakeoverPrompt}
    />
  );

  if (typeof document === 'undefined') {
    return (
      <>
        {screenshareTabAudioPromptDialog}
        {screenshareTakeoverDialog}
        {callSwitchConfirmDialog}
        {callRefreshConfirmDialog}
        {dockContent}
      </>
    );
  }

  /** PiP window open but its styles are not loaded yet: a loading view, while the dock stays in the page. */
  const pipLoadingPortal =
    pipWindow && !pipWindow.closed && !inDocumentPip
      ? createPortal(<CallDocumentPipLoadingView />, pipWindow.document.body)
      : null;
  return (
    <>
      {screenshareTabAudioPromptDialog}
      {screenshareTakeoverDialog}
      {callSwitchConfirmDialog}
      {callRefreshConfirmDialog}
      {dockHost.host ? createPortal(dockContent, dockHost.host) : null}
      {pipLoadingPortal}
    </>
  );
}
