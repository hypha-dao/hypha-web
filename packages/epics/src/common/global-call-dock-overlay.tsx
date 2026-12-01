'use client';

import React from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import {
  AppWindow,
  ArrowUpRight,
  Fullscreen,
  Loader2,
  Maximize2,
  Minimize,
  Minimize2,
} from 'lucide-react';
import { getEnableCallDocumentPip } from '@hypha-platform/feature-flags/client';
import {
  useMatrix,
  useMe,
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
  DEFAULT_CALL_FULL_VIEW_LAYOUT,
  HumanChatPanelCallBanner,
  HumanChatPanelCaptureConsentBanner,
  HumanChatPanelCallStage,
  HumanChatPanelCallFullViewLayoutMenu,
  HumanChatPanelInCallControls,
  HumanChatPanelCallSwitchConfirmDialog,
  HumanChatPanelCallRefreshConfirmDialog,
  HumanChatPanelScreenshareTakeoverDialog,
  HumanChatPanelCallRaisedHandsStrip,
  readCallFullViewLayoutFromStorage,
  persistCallFullViewLayout,
  type CallFullViewLayoutMode,
  type CallFullViewPaneSplit,
  readCallFullViewPaneSplit,
  persistCallFullViewPaneSplit,
  resolveCallViewportTier,
} from './human-chat-panel';
import {
  resolveScreenshareDockHeight,
  SCREENSHARE_FILMSTRIP_DOCK_WIDTH,
} from './human-chat-panel/call-screenshare-filmstrip-geometry';
import {
  CALL_DOCUMENT_PIP_CALL,
  CALL_DOCUMENT_PIP_FILMSTRIP_WIDTH,
  clampCallDocumentPipWindowSize,
  resolveCallDocumentPipViewportMaxHeight,
  type CallDocumentPipWindowMode,
} from './human-chat-panel/call-document-pip-window-geometry';
import { resolveCallDockPortalTarget } from './human-chat-panel/call-feed-tile-audio';
import { useCallMemberLabelResolver } from './human-chat-panel/use-call-member-label-resolver';
import type { UseMembers } from '../spaces';
import { resolveSignalThreadByMatrixRoom } from './human-chat-panel/resolve-signal-thread-by-matrix-room';
import { useGlobalCallDock } from './global-call-dock-context';
import { toCallBackgroundEffectControl } from './human-chat-panel/human-chat-panel-call-background-effect-menu';
import { toCallCameraDeviceControl } from './human-chat-panel/human-chat-panel-call-camera-menu';
import {
  toCallMicrophoneDeviceControl,
  toCallSpeakerDeviceControl,
} from './human-chat-panel/human-chat-panel-call-audio-device-menu';
import { useHumanChatPanel } from './human-chat-panel-context';
import { getLocaleFromPath } from './get-locale-from-path';
import { useCallDockDocumentPip } from './use-call-dock-document-pip';
import { useScreenshareTabAudioPrompt } from './human-chat-panel/use-screenshare-tab-audio-prompt';
import { CallScreenshareTabAudioPipStrip } from './human-chat-panel/call-screenshare-tab-audio-pip-strip';
import { shouldShowCallScaleWarning } from './human-chat-panel/call-scale-warning';
import { useCallDocumentKeepalive } from './use-call-document-keepalive';
import { useSpaceAccentPortalStyles } from '../spaces/components/space-accent-portal-context';
import { callAccentAlertText } from './human-chat-panel/call-accent-alert-styles';
import { useCallBrowserFullscreen } from './use-call-browser-fullscreen';
import {
  classifyCallPipClose,
  isSharePickerNeedsClickError,
  shouldOpenPipOnCallStart,
} from './call-auto-pip';
import { useCallAutoPip, useCallAutoPipSupported } from './use-call-auto-pip';
import { shouldKeepCallBrowserFullscreen } from './call-browser-fullscreen';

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
const EXPANDED_GEOMETRY: Pick<DockGeometry, 'width' | 'height'> = {
  width: 640,
  height: 420,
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
      className="pointer-events-none text-foreground/60"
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
): DockGeometry {
  return clampScreenshareDockGeometry({
    x: chosen?.x ?? 0,
    y: chosen?.y ?? 0,
    width: chosen?.size?.width ?? SCREENSHARE_DOCK_GEOMETRY.width,
    height:
      chosen?.size?.height ??
      resolveScreenshareDockHeight({
        participantCount: Math.max(1, participantCount),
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
};

export function GlobalCallDockOverlay({
  useMembers,
}: GlobalCallDockOverlayProps) {
  const t = useTranslations('GlobalCallDock');
  const tCapture = useTranslations('HumanChatPanel');
  const isMobile = useIsMobile() ?? false;
  const prefersCoarsePointer = usePrefersCoarsePointer() ?? false;
  /** iPad and other touch tablets often exceed the mobile width breakpoint. */
  const isTouchDock = isMobile || prefersCoarsePointer;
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
    showFloatingDock,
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
    remoteMediaWarming,
    turnServerUnavailable,
    dismissTurnServerUnavailableBanner,
    dismissRemoteMediaStallBanner,
    retryRemoteMediaConnection,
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
    sendReaction,
    toggleRaiseHand,
    raisedHands,
    getFloatingReactions,
    isHandRaised,
    getRaiseHandOrder,
    floatingReactionsVersion,
  } = useGlobalCallDock();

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

  const [layoutMode, setLayoutMode] = React.useState<CallFullViewLayoutMode>(
    DEFAULT_CALL_FULL_VIEW_LAYOUT,
  );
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
  );
  const pipWindow = CALL_DOCUMENT_PIP_ENABLED ? pipWindowRaw : null;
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
  const spaceAccentStyles = useSpaceAccentPortalStyles();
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
    setLayoutMode(readCallFullViewLayoutFromStorage());
  }, []);

  React.useEffect(() => {
    if (!isScreensharing || roomGroupCallDeviceCount <= 1) return;
    setLayoutMode('sideBySide');
    persistCallFullViewLayout('sideBySide');
  }, [isScreensharing, roomGroupCallDeviceCount]);

  const onShareLayoutModeChange = React.useCallback(
    (mode: CallFullViewLayoutMode) => {
      persistCallFullViewLayout(mode);
      setLayoutMode(mode);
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
      ),
    );
  }, [
    isDocumentPipOpen,
    isMobile,
    isScreensharing,
    screenshareFilmstripParticipantCount,
    showFloatingDock,
  ]);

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

  const locale = React.useMemo(() => getLocaleFromPath(pathname), [pathname]);
  const callSpaceSlug = React.useMemo(
    () => readCallSpaceSlug(pinnedCallSpaceSlug, activeSpaceSlug, activeRoomId),
    [activeRoomId, activeSpaceSlug, pinnedCallSpaceSlug],
  );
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
    const destinationHref = `/${locale}/dho/${callSpaceSlug}/coherence`.replace(
      /\/$/,
      '',
    );

    const signalTarget = await resolveSignalThreadByMatrixRoom(
      activeRoomId.trim(),
    );
    if (
      signalTarget &&
      signalTarget.spaceSlug.trim() === callSpaceSlug.trim()
    ) {
      openCoherenceChat(
        signalTarget.roomId,
        signalTarget.signalTitle,
        signalTarget.signalSlug,
      );
    }

    openHumanChatPanel();

    if (normalizedPath !== destinationHref) {
      router.push(destinationHref);
    }
  }, [
    activeRoomId,
    callSpaceSlug,
    locale,
    openCoherenceChat,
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

  if (!showFloatingDock || !activeRoomId) {
    return (
      <>
        {callSwitchConfirmDialog}
        {callRefreshConfirmDialog}
      </>
    );
  }

  const captureUploadFinalizing =
    recordingStatus === 'uploading' &&
    callState !== 'connected' &&
    callState !== 'connecting' &&
    callState !== 'awaiting_media' &&
    callState !== 'initializing';
  const inDocumentPip = Boolean(pipWindow);
  const dockCompact = inDocumentPip;
  const modeIsFullscreen = dockMode === 'fullscreen' && !inDocumentPip;
  /** The page is in browser fullscreen: the dock covers the whole screen. */
  const screenIsFullscreen = modeIsFullscreen && browserFullscreenActive;
  const containerStyle: React.CSSProperties = inDocumentPip
    ? { width: '100%', height: '100%' }
    : screenIsFullscreen
    ? { left: 0, right: 0, top: 0, bottom: 0 }
    : modeIsFullscreen
    ? {
        left: isMobile ? 8 : 16,
        right: isMobile ? 8 : 16,
        top: isMobile ? 8 : 72,
        bottom: isMobile ? 8 : 16,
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
  const showTabAudioPipStrip =
    inDocumentPip &&
    screenshareTabAudioMissing &&
    isScreensharing &&
    callState === 'connected';
  const showCallScaleWarning = shouldShowCallScaleWarning(
    roomGroupCallDeviceCount,
  );
  const showDockBanner =
    errorCode != null ||
    screenshareErrorCode != null ||
    remoteMediaStall ||
    remoteMediaWarming ||
    turnServerUnavailable ||
    showCallScaleWarning ||
    (!inDocumentPip && screenshareTabAudioMissing && isScreensharing) ||
    cameraAccessBlocked ||
    cameraDeviceNotice != null ||
    microphoneDeviceNotice != null ||
    sessionRefreshFailedDuringCall;
  const dockCallSessionActive =
    callState === 'connected' ||
    callState === 'connecting' ||
    callState === 'awaiting_media' ||
    callState === 'initializing';
  /** Full-screen mobile dock: mirror sidebar in-call status row (CSH-QA-1 on touch). */
  const showTouchDockCallStatusBanner =
    isTouchDock && !inDocumentPip && !showDockBanner && dockCallSessionActive;
  /** Mobile dock is always edge-to-edge; panel layout avoids full-view splitters eating taps. */
  const dockStageLayout = isMobile
    ? 'panel'
    : modeIsFullscreen
    ? 'fullView'
    : 'panel';
  const dockViewportTier = resolveCallViewportTier({
    dockMode,
    isDocumentPip: isDocumentPipOpen,
    stageLayout: dockStageLayout,
  });
  /** Production: same light circular toolbar in dock, sidebar, and desktop fullscreen. */
  const dockControlsVariant = 'inBanner';
  const dockControlsLayout =
    isMobile || modeIsFullscreen
      ? 'centered'
      : dockCompact
      ? 'inline'
      : 'centered';
  const dockControlsDensity = inDocumentPip ? 'pip' : 'default';
  const lockStagePointerEvents =
    !isScreensharing && !inDocumentPip && !isTouchDock;

  const dockContent = (
    <div
      ref={dockRef}
      data-testid="global-call-dock"
      data-hypha-call-dock
      className={cn(
        inDocumentPip
          ? 'relative flex h-full w-full min-h-0 min-w-0 select-none flex-col overflow-hidden rounded-lg border border-border/60 bg-background/95 shadow-lg'
          : cn(
              'fixed z-[130] flex select-none flex-col rounded-xl border border-border/60 shadow-2xl',
              isTouchDock
                ? 'bg-background'
                : 'bg-background/95 backdrop-blur-sm',
              'min-h-0 min-w-0 overflow-hidden',
              !isMobile && !modeIsFullscreen && !isScreensharing
                ? 'min-h-[320px] min-w-[480px]'
                : '',
            ),
        modeIsFullscreen ? 'rounded-lg' : '',
        screenIsFullscreen
          ? 'rounded-none border-0 bg-background backdrop-blur-none'
          : '',
      )}
      style={{ ...spaceAccentStyles, ...containerStyle }}
    >
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[inherit]">
        {inDocumentPip ? (
          <div className="pointer-events-auto flex h-6 shrink-0 items-center gap-1 border-b border-border/50 bg-muted/45 px-1 py-0">
            <p
              className="min-w-0 flex-1 truncate text-[9px] font-medium leading-none text-foreground"
              title={t('callTitle', { count: roomGroupCallDeviceCount })}
            >
              {t('callTitle', { count: roomGroupCallDeviceCount })}
            </p>
            {callSpaceHref ? (
              <button
                type="button"
                data-no-dock-drag
                onClick={() => {
                  void onOpenCallSpace();
                }}
                className="inline-flex h-5 shrink-0 items-center justify-center gap-0.5 rounded border border-border/60 bg-background px-1 text-[8px] leading-none hover:bg-muted"
                aria-label={t('openSpaceLabel')}
                title={t('openSpaceLabel')}
              >
                <ArrowUpRight className="h-3 w-3 shrink-0" />
                <span className="max-w-[3.25rem] truncate">
                  {t('spaceButton')}
                </span>
              </button>
            ) : null}
            <button
              type="button"
              data-no-dock-drag
              onClick={onToggleDocumentPip}
              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-border/60 bg-background hover:bg-muted"
              aria-label={t('closeFloatingWindowLabel')}
              title={t('closeFloatingWindowLabel')}
            >
              <AppWindow className="h-3 w-3 shrink-0" />
            </button>
          </div>
        ) : (
          <div
            className={cn(
              'pointer-events-auto flex shrink-0 items-center gap-1 border-b border-border/50 touch-manipulation',
              isTouchDock ? 'bg-background' : 'bg-muted/45',
              dockCompact ? 'px-1.5 py-1' : 'px-2.5 py-2',
              modeIsFullscreen || isTouchDock
                ? 'cursor-default'
                : 'cursor-grab active:cursor-grabbing',
            )}
            onPointerDown={isTouchDock ? undefined : onDragStart}
          >
            <p
              className={cn(
                'min-w-0 flex-1 truncate font-medium text-foreground',
                dockCompact ? 'text-[11px]' : 'text-xs',
              )}
            >
              {t('callTitle', { count: roomGroupCallDeviceCount })}
            </p>
            {/* The space would open behind the maximized call, out of sight. */}
            {!isMobile && callSpaceHref && !modeIsFullscreen && (
              <button
                type="button"
                data-no-dock-drag
                onClick={() => {
                  void onOpenCallSpace();
                }}
                className={cn(
                  'inline-flex items-center rounded-md border border-border/60 bg-background hover:bg-muted',
                  dockCompact
                    ? 'h-6 justify-center gap-0.5 px-1.5 text-[10px]'
                    : 'h-7 gap-1 px-2 text-xs',
                )}
                aria-label={t('openSpaceLabel')}
                title={t('openSpaceLabel')}
              >
                <ArrowUpRight
                  className={dockCompact ? 'h-3 w-3' : 'h-3.5 w-3.5'}
                />
                {t('spaceButton')}
              </button>
            )}
            {!isMobile &&
            dockStageLayout === 'fullView' &&
            isScreensharing &&
            roomGroupCallDeviceCount > 1 &&
            !dockCompact ? (
              <HumanChatPanelCallFullViewLayoutMenu
                value={layoutMode}
                onValueChange={onShareLayoutModeChange}
                className="shrink-0"
              />
            ) : null}
            {!isMobile && isDocumentPipSupported && !isDocumentPipOpen ? (
              <button
                type="button"
                data-no-dock-drag
                data-call-fullscreen-rearm-skip
                onClick={onToggleDocumentPip}
                className={cn(
                  'inline-flex shrink-0 items-center justify-center rounded-md border border-border/60 bg-background hover:bg-muted',
                  dockCompact ? 'h-6 w-6' : 'h-7 w-7',
                )}
                aria-label={t('openFloatingWindowLabel')}
                title={t('openFloatingWindowLabel')}
              >
                <AppWindow
                  className={dockCompact ? 'h-3 w-3' : 'h-3.5 w-3.5'}
                />
              </button>
            ) : null}
            {!isMobile && !isScreensharing && !isDocumentPipOpen ? (
              <div className="flex items-center gap-1">
                {modeIsFullscreen ? (
                  <button
                    type="button"
                    data-no-dock-drag
                    data-call-fullscreen-rearm-skip
                    onClick={onRestoreDock}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border/60 bg-background hover:bg-muted"
                    aria-label={t('minimizeLabel')}
                    title={t('minimizeLabel')}
                  >
                    <Minimize2 className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    data-no-dock-drag
                    data-call-fullscreen-rearm-skip
                    onClick={onMaximizeDock}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border/60 bg-background hover:bg-muted"
                    aria-label={t('expandLabel')}
                    title={t('expandLabel')}
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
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
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border/60 bg-background hover:bg-muted"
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
                      <Minimize className="h-3.5 w-3.5" />
                    ) : (
                      <Fullscreen className="h-3.5 w-3.5" />
                    )}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        )}

        <div
          className={cn(
            'min-h-0 min-w-0 overflow-hidden flex min-h-0 flex-1 flex-col',
            lockStagePointerEvents
              ? 'pointer-events-none [&_*]:pointer-events-none [&_[data-call-badge-control]]:pointer-events-auto'
              : '[&_video]:pointer-events-none [&_canvas]:pointer-events-none [&_[data-call-interactive]]:pointer-events-auto',
          )}
        >
          {captureUploadFinalizing ? (
            <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 px-4 py-6 text-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              <p className="text-sm text-muted-foreground">
                {tCapture('callCaptureStatusSaving')}
              </p>
            </div>
          ) : (
            <HumanChatPanelCallStage
              client={client}
              roomId={activeRoomId}
              liveKitRoom={room}
              callKind={callKind}
              isLocalVideoMuted={isLocalVideoMuted}
              isMicrophoneMuted={isMicrophoneMuted}
              isScreensharing={isScreensharing}
              callState={callState}
              feedVersion={feedVersion}
              activeSpeakerKey={activeSpeakerKey}
              currentUserId={currentUserId}
              inCallUserIds={inCallUserIdsForRoster}
              remoteMediaStall={remoteMediaStall}
              currentUserProfileAvatarUrl={me?.avatarUrl ?? null}
              resolveMemberLabel={resolveMemberLabel}
              layout={dockStageLayout}
              viewportTier={dockViewportTier}
              panelMobileLayout={isTouchDock}
              panelFlush={dockStageLayout === 'panel'}
              fullViewOpen={dockStageLayout === 'fullView'}
              fullViewLayoutMode={layoutMode}
              fullViewPaneSplit={paneSplit}
              onFullViewPaneSplitChange={onPaneSplitChange}
              isDocumentPipOpen={isDocumentPipOpen}
              getFloatingReactions={getFloatingReactions}
              isHandRaised={isHandRaised}
              getRaiseHandOrder={getRaiseHandOrder}
              floatingReactionsVersion={floatingReactionsVersion}
            />
          )}
        </div>

        <div
          onPointerDown={(event) => {
            event.stopPropagation();
          }}
          className={cn(
            'pointer-events-auto relative isolate shrink-0 touch-manipulation border-t border-border/50',
            inDocumentPip
              ? /**
                 * Was a fixed h-8 with py-0 sized to exactly fit the 28px
                 * buttons — flush top/bottom, no breathing room. Now that
                 * the capture-consent banner floats above instead of
                 * sharing this box, there's no reason to keep it pinned to
                 * that minimum; let padding size it instead.
                 */
                'z-40 overflow-visible bg-background/95 px-1 py-1.5 backdrop-blur-sm'
              : cn(
                  'z-30 overflow-visible py-2',
                  isTouchDock ? 'bg-background' : 'bg-muted/35',
                  dockCompact ? 'px-2' : 'px-3 sm:px-4',
                ),
          )}
        >
          {captureUploadFinalizing ? (
            recordingError?.trim() ? (
              <p className={cn('text-[11px]', callAccentAlertText)}>
                {recordingError}
              </p>
            ) : null
          ) : (
            <>
              {captureConsent &&
              callState === 'connected' &&
              !showDockBanner &&
              !showTabAudioPipStrip ? (
                <HumanChatPanelCaptureConsentBanner
                  consent={captureConsent}
                  roomId={activeRoomId}
                  variant="inCall"
                  className={cn(
                    'rounded-none border-x-0 border-t-0',
                    inDocumentPip
                      ? /**
                         * The PiP footer is a fixed h-8 strip. Letting this
                         * banner sit in normal flow pushed the toolbar
                         * buttons below it — and out of the fixed-height,
                         * overflow-hidden PiP window entirely, taking their
                         * click targets with them. Float it above the
                         * toolbar instead, like the dropdown menus do.
                         */
                        'absolute inset-x-0 bottom-full z-20 mb-0 max-h-[min(40vh,6rem)] overflow-y-auto border-b-0 border-t px-2 py-1 shadow-lg [&_p]:text-[10px] [&_p]:leading-tight'
                      : dockCompact
                      ? '-mx-1 -mt-1 mb-1 px-2 py-1 [&_p]:text-[10px] [&_p]:leading-tight'
                      : '-mx-2 -mt-2 mb-2',
                  )}
                />
              ) : null}
              {showTabAudioPipStrip ? (
                <CallScreenshareTabAudioPipStrip
                  onRetry={() => {
                    void retryScreenshareWithTabAudio();
                  }}
                />
              ) : null}
              {showDockBanner ? (
                <HumanChatPanelCallBanner
                  alertsOnly
                  alertDensity={inDocumentPip ? 'pip' : 'default'}
                  callState={callState}
                  callKind={callKind}
                  errorCode={errorCode}
                  isScreensharing={isScreensharing}
                  remoteScreenshareActive={remoteScreenshareActive}
                  screenshareErrorCode={screenshareErrorCode}
                  screenshareTabAudioMissing={screenshareTabAudioMissing}
                  onDismissScreenshareTabAudioHint={
                    dismissScreenshareTabAudioHint
                  }
                  onRetryScreenshareWithTabAudio={() => {
                    void retryScreenshareWithTabAudio();
                  }}
                  cameraAccessBlocked={cameraAccessBlocked}
                  onDismissCameraAccessBlocked={dismissCameraAccessBlocked}
                  cameraDeviceNotice={cameraDeviceNotice}
                  onDismissCameraDeviceNotice={dismissCameraDeviceNotice}
                  microphoneDeviceNotice={microphoneDeviceNotice}
                  onDismissMicrophoneDeviceNotice={
                    dismissMicrophoneDeviceNotice
                  }
                  sessionRefreshFailedDuringCall={
                    sessionRefreshFailedDuringCall
                  }
                  onReconnectMatrixSession={() => {
                    void refreshSession();
                  }}
                  tabBackgroundWhileInCall={false}
                  isMicrophoneMuted={isMicrophoneMuted}
                  isLocalVideoMuted={isLocalVideoMuted}
                  participantCount={roomGroupCallDeviceCount}
                  othersInRoomCallCount={othersInRoomCallCount}
                  remoteMediaStall={remoteMediaStall}
                  remoteMediaWarming={remoteMediaWarming}
                  turnServerUnavailable={turnServerUnavailable}
                  onDismissTurnServerUnavailable={
                    dismissTurnServerUnavailableBanner
                  }
                  onDismissRemoteMediaStall={dismissRemoteMediaStallBanner}
                  onRetryRemoteMedia={retryRemoteMediaConnection}
                  showScaleWarning={showCallScaleWarning}
                  onLeave={() => {
                    void leave();
                  }}
                  onToggleMic={onToggleMic}
                  onToggleCamera={onToggleCamera}
                  onStartScreenshare={onStartScreenshareWithPip}
                  onStopScreenshare={onStopScreenshare}
                  voiceProcessingPreset={voiceProcessingPreset}
                  onVoiceProcessingPresetChange={onVoiceProcessingPresetChange}
                  backgroundEffect={backgroundEffectControl}
                  cameraDevice={cameraDeviceControl}
                  microphoneDevice={microphoneDeviceControl}
                  speakerDevice={speakerDeviceControl}
                  unsupportedVoiceProcessingConstraints={
                    unsupportedVoiceProcessingConstraints
                  }
                  captureMode={captureMode}
                  capturePreference={capturePreference}
                  capturePreferenceSelected={capturePreferenceSelected}
                  onCapturePreferenceChange={onCapturePreferenceChange}
                  onStartCapture={onStartCaptureWithMode}
                  onPauseCapture={onPauseCapture}
                  onResumeCapture={onResumeCapture}
                  onStopCapture={onStopCapture}
                  recordingStatus={recordingStatus}
                  recordingError={recordingError}
                  recordingWarning={recordingWarning}
                  canRetryRecordingUpload={canRetryRecordingUpload}
                  onRetryRecordingUpload={() => void retryRecordingUpload()}
                  captureConsent={captureConsent}
                  roomId={activeRoomId}
                  onDismissScreenshareError={dismissScreenshareError}
                  onRetryCall={retryFromError}
                  onDismissCallError={dismissCallError}
                />
              ) : null}
              {showTouchDockCallStatusBanner ? (
                <div
                  className={cn(
                    'border-b border-border/50 bg-muted/30',
                    dockCompact ? 'px-2 py-1' : 'px-2 py-1.5',
                  )}
                >
                  <HumanChatPanelCallBanner
                    participantRowOnly
                    callState={callState}
                    callKind={callKind}
                    errorCode={errorCode}
                    isScreensharing={isScreensharing}
                    remoteScreenshareActive={remoteScreenshareActive}
                    screenshareErrorCode={screenshareErrorCode}
                    screenshareTabAudioMissing={screenshareTabAudioMissing}
                    onDismissScreenshareTabAudioHint={
                      dismissScreenshareTabAudioHint
                    }
                    onRetryScreenshareWithTabAudio={() => {
                      void retryScreenshareWithTabAudio();
                    }}
                    cameraAccessBlocked={cameraAccessBlocked}
                    onDismissCameraAccessBlocked={dismissCameraAccessBlocked}
                    cameraDeviceNotice={cameraDeviceNotice}
                    onDismissCameraDeviceNotice={dismissCameraDeviceNotice}
                    microphoneDeviceNotice={microphoneDeviceNotice}
                    onDismissMicrophoneDeviceNotice={
                      dismissMicrophoneDeviceNotice
                    }
                    sessionRefreshFailedDuringCall={
                      sessionRefreshFailedDuringCall
                    }
                    onReconnectMatrixSession={() => {
                      void refreshSession();
                    }}
                    tabBackgroundWhileInCall={false}
                    isMicrophoneMuted={isMicrophoneMuted}
                    isLocalVideoMuted={isLocalVideoMuted}
                    participantCount={roomGroupCallDeviceCount}
                    othersInRoomCallCount={othersInRoomCallCount}
                    remoteMediaStall={remoteMediaStall}
                    remoteMediaWarming={remoteMediaWarming}
                    onDismissRemoteMediaStall={dismissRemoteMediaStallBanner}
                    onRetryRemoteMedia={retryRemoteMediaConnection}
                    showScaleWarning={showCallScaleWarning}
                    onLeave={() => {
                      void leave();
                    }}
                    onToggleMic={onToggleMic}
                    onToggleCamera={onToggleCamera}
                    onStartScreenshare={onStartScreenshareWithPip}
                    onStopScreenshare={onStopScreenshare}
                    voiceProcessingPreset={voiceProcessingPreset}
                    onVoiceProcessingPresetChange={
                      onVoiceProcessingPresetChange
                    }
                    backgroundEffect={backgroundEffectControl}
                    cameraDevice={cameraDeviceControl}
                    microphoneDevice={microphoneDeviceControl}
                    speakerDevice={speakerDeviceControl}
                    unsupportedVoiceProcessingConstraints={
                      unsupportedVoiceProcessingConstraints
                    }
                    captureMode={captureMode}
                    capturePreference={capturePreference}
                    capturePreferenceSelected={capturePreferenceSelected}
                    onCapturePreferenceChange={onCapturePreferenceChange}
                    onStartCapture={onStartCaptureWithMode}
                    onPauseCapture={onPauseCapture}
                    onResumeCapture={onResumeCapture}
                    onStopCapture={onStopCapture}
                    recordingStatus={recordingStatus}
                    recordingError={recordingError}
                    recordingWarning={recordingWarning}
                    canRetryRecordingUpload={canRetryRecordingUpload}
                    onRetryRecordingUpload={() => void retryRecordingUpload()}
                    captureConsent={captureConsent}
                    roomId={activeRoomId}
                    onDismissScreenshareError={dismissScreenshareError}
                    onRetryCall={retryFromError}
                    onDismissCallError={dismissCallError}
                  />
                </div>
              ) : null}
              {raisedHands.length > 0 && !inDocumentPip ? (
                <HumanChatPanelCallRaisedHandsStrip
                  raisedHands={raisedHands}
                  resolveMemberLabel={resolveMemberLabel}
                  className={cn(
                    isTouchDock && 'border-border bg-muted',
                    dockCompact && '-mx-2 -mt-2 mb-1 border-x-0',
                  )}
                />
              ) : null}
              <HumanChatPanelInCallControls
                callState={callState}
                isMicrophoneMuted={isMicrophoneMuted}
                isLocalVideoMuted={isLocalVideoMuted}
                isScreensharing={isScreensharing}
                remoteScreenshareActive={remoteScreenshareActive}
                onToggleMic={onToggleMic}
                onToggleCamera={onToggleCamera}
                onStartScreenshare={onStartScreenshareWithPip}
                onStopScreenshare={onStopScreenshare}
                voiceProcessingPreset={voiceProcessingPreset}
                onVoiceProcessingPresetChange={onVoiceProcessingPresetChange}
                backgroundEffect={backgroundEffectControl}
                cameraDevice={cameraDeviceControl}
                microphoneDevice={microphoneDeviceControl}
                speakerDevice={speakerDeviceControl}
                unsupportedVoiceProcessingConstraints={
                  unsupportedVoiceProcessingConstraints
                }
                captureMode={captureMode}
                capturePreference={capturePreference}
                capturePreferenceSelected={capturePreferenceSelected}
                onCapturePreferenceChange={onCapturePreferenceChange}
                onStartCapture={onStartCaptureWithMode}
                onPauseCapture={onPauseCapture}
                onResumeCapture={onResumeCapture}
                onStopCapture={onStopCapture}
                recordingStatus={recordingStatus}
                recordingError={recordingError}
                recordingWarning={recordingWarning}
                canRetryRecordingUpload={canRetryRecordingUpload}
                onRetryRecordingUpload={() => void retryRecordingUpload()}
                onLeave={() => {
                  void leave();
                }}
                canSendCallReactions={canSendCallReactions}
                localHandRaised={localHandRaised}
                onSendReaction={sendReaction}
                onToggleRaiseHand={toggleRaiseHand}
                density={dockControlsDensity}
                variant={dockControlsVariant}
                inBannerLayout={dockControlsLayout}
                controlsMode={
                  isScreensharing ? 'screenshare_essential' : 'full'
                }
              />
            </>
          )}
        </div>
      </div>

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

  const portalTarget = resolveCallDockPortalTarget(pipWindow, document);
  const portalContent =
    inDocumentPip && !pipStylesReady ? (
      <CallDocumentPipLoadingView />
    ) : (
      dockContent
    );
  return (
    <>
      {screenshareTabAudioPromptDialog}
      {screenshareTakeoverDialog}
      {callSwitchConfirmDialog}
      {callRefreshConfirmDialog}
      {createPortal(portalContent, portalTarget)}
    </>
  );
}
