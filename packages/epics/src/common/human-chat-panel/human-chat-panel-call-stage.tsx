'use client';

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import type { MatrixClient, Room as MatrixRoom } from 'matrix-js-sdk';
import type { Room as LiveKitRoom } from 'livekit-client';
import {
  CallFeedEvent,
  type CallFeed,
} from 'matrix-js-sdk/lib/webrtc/callFeed';
import { useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';
import {
  AlertTriangle,
  Loader2,
  Maximize2,
  MicOff,
  Minimize2,
  User,
} from 'lucide-react';
import {
  shouldMirrorCallFeedVideoForDisplay,
  usePersonBySub,
  useUserPrivyIdByMatrixId,
  type SpaceGroupCallState,
} from '@hypha-platform/core/client';
import { Skeleton, useIsMobile } from '@hypha-platform/ui';
import {
  matrixMemberDisplayLabel,
  matrixUserIdToCanonicalPrivySub,
  needsHyphaProfileResolutionForMatrixLabel,
  looksLikeTechnicalMatrixDisplayName,
} from './matrix-room-member-display';
import {
  CALL_FEED_VIDEO_LABEL_NAME_CLASS,
  CALL_TILE_QUIET_GROUND_CLASS,
  callTileLabelChipStyle,
  resolveCallFeedAudioScrimLayout,
  resolveCallFeedVideoParticipantLabelLayout,
} from './call-feed-tile-chrome';
import {
  NO_CALL_TILE_CHROME_OFFSETS,
  resolveCallPagerTop,
  resolveCallTileChromeOffsets,
  type CallRect,
  CALL_TILE_BADGE_EXTRA_INSET_PX,
} from './call-surface-chrome';
import {
  CallTileSpeakerThread,
  CallTileThreadField,
} from './call-tile-threads';
import { CallAudioVoiceWaves } from './call-audio-voice-waves';
import { CallShareQualityOverlay } from './call-share-quality-overlay';
import { useRemoteShareQuality } from './use-remote-share-quality';
import {
  usePublishShareQualityPicker,
  useRemoteShareQualityChoice,
} from './use-remote-share-quality-choice';
import { buildCallShareQualityOptions } from './call-share-quality-options';
import {
  CALL_PARTICIPANT_PROFILE_TIMEOUT_MS,
  resolveCallParticipantDisplayText,
  shouldShowCallParticipantNameSkeleton,
} from './call-participant-display-name';
import { CallFullViewPaneSplitter } from './human-chat-panel-call-full-view-pane-splitter';
import type { CallFullViewPaneSplit } from './call-full-view-split';
import { resolveCallStageShareLayout } from './call-stage-share-layout';
import {
  feedReportsAudioMutedForTile,
  formatCallShareTileLabel,
  buildRemoteCallAudioSinkEntries,
} from './call-feed-tile-audio';
import {
  createCallFeedVideoStream,
  hasWarmingCallFeedVideoTrack,
  isCallFeedVideoSurfaceReady,
  resolveCallFeedLiveVideoTrack,
  resolveCallFeedVideoSurfaceClassName,
} from './call-feed-tile-video';
import {
  callMediaElementHasVideoTrack,
  resolveCallMediaOnVisible,
} from './call-media-visibility';
import { registerCallPlaybackElement } from './call-playback-registry';
import { feedIdentity, feedKey } from './call-feed-key';
import {
  CallRemoteAudioSinks,
  useRetainedCallAudioSinkEntries,
} from './call-remote-audio-sinks';
import { callAccentAlertOnDarkText } from './call-accent-alert-styles';
import {
  CallTileAwayShade,
  CallTileSepia,
  CallTileStateBadges,
  CallTileStateRing,
  callTileBadgeColumnHeight,
  CallTileStateStyles,
  resolveCallTileStateKind,
  type CallTileEdgeKind,
} from './call-tile-state';
import { CallConnectionQualityBadge } from './call-connection-quality-badge';
import {
  feedKeyForActive,
  liveKitTrackFromCallFeed,
  onFeedAudioMute,
  onFeedVideoMute,
  publishedDimensionsFromCallFeed,
  remotePublicationFromCallFeed,
} from './call-livekit-feed-adapter';
import { useCallFeeds } from './use-call-feeds';
import type { CallFeedSnapshot } from './call-livekit-feed-adapter';
import {
  NO_CALL_TILE_REACTIONS,
  type CallTileReactions,
} from './use-call-reactions';
import {
  DEFAULT_CALL_LAYOUT_SPLIT,
  solveCallLayout,
  type CallLayoutId,
  type CallLayoutInput,
  type CallLayoutItem,
  type CallLayoutRect,
  type CallLayoutResult,
  type CallLayoutSplitKind,
} from './call-layout-solver';
import {
  DEFAULT_CALL_LAYOUT_CHOICES,
  sanitizeCallLayoutChoices,
  type CallLayoutChoices,
} from './call-layout-choice';
import {
  INITIAL_TILE_SLOTS,
  TILE_SLOT_GRACE_MS,
  reduceTileSlots,
  type SlotParticipant,
  type TileSlot,
} from './call-tile-slots';
import {
  callMyceliumChromeInset,
  callMyceliumHasSoftEdge,
} from './call-mycelium-edge';
import {
  CallMyceliumLayer,
  useCallMyceliumIntroEntry,
} from './call-mycelium-layer';
import {
  CallMyceliumStateLayer,
  type CallMyceliumStateTile,
} from './call-mycelium-state-layer';

export type HumanChatPanelCallStageLayout = 'panel' | 'fullView' | 'hidden';

type HumanChatPanelCallStageBaseProps = {
  client: MatrixClient | null;
  roomId: string | null;
  liveKitRoom: LiveKitRoom | null;
  callKind: 'audio' | 'video' | null;
  isLocalVideoMuted: boolean;
  /** GroupCall mic mute — use for local tiles (CallFeed often has no audio tracks on camera feed). */
  isMicrophoneMuted?: boolean;
  isScreensharing: boolean;
  callState: SpaceGroupCallState;
  feedVersion: number;
  activeSpeakerKey: string | null;
  currentUserId: string | null;
  resolveMemberLabel: (userId: string | undefined) => string;
  /** App profile / DB avatar for the signed-in user (for local tile when no Matrix avatar). */
  currentUserProfileAvatarUrl?: string | null;
  /**
   * Matrix `m.call.*` / GroupCall `participants` (room state) can list others before
   * `userMediaFeeds` get a WebRTC `CallFeed`. Used to show placeholder tiles so the
   * stage matches the member count (§ Hypha: avoid “2 members, 1 tile”).
   */
  inCallUserIds?: string[] | null;
  /** True when remote participant map has users but feeds never attached (show stall copy). */
  remoteMediaStall?: boolean;
  getTileReactions?: (userId: string | null | undefined) => CallTileReactions;
  /** Attention as the tile shows it: in line and not Away. */
  isAttentionShown?: (userId: string | null | undefined) => boolean;
  /** Place in line, Away people included. */
  getAttentionOrder?: (userId: string | null | undefined) => number | null;
  isAway?: (userId: string | null | undefined) => boolean;
  /**
   * Bumps when moods or emoji change. Only forces a stage re-render so tiles receive fresh
   * reaction props; it must never be part of a tile `key` (remounts media).
   */
  reactionsVersion?: number;
  /** The energy of the call, -1..1, from the moods seen here (drives the mycelium). */
  getCallEnergy?: () => number;
};

type HumanChatPanelCallStageProps = HumanChatPanelCallStageBaseProps & {
  layout: HumanChatPanelCallStageLayout;
  /** In panel layout, choose between immersive crop (`cover`) and full-frame (`contain`). */
  panelVideoFit?: 'cover' | 'contain';
  /**
   * Edge-to-edge tiles (global call dock): no inset padding or rounded tile corners. The stage
   * then fills its parent; without it (sidebar) the stage sizes itself by aspect ratio.
   */
  panelFlush?: boolean;
  /** Shown in panel when full view is available; opens the enlarged dialog. */
  onRequestFullView?: () => void;
  /** `true` when the app-level full-view dialog is open; hides the inline stage so one video tree remains mounted. */
  fullViewOpen?: boolean;
  /** `ref` for the expand trigger (return focus on dialog close; Radix handles this if this ref is the trigger). */
  fullViewTriggerRef?: RefObject<HTMLButtonElement | null>;
  /**
   * The member's stored layouts (#2597): `camera` without a share, `share` with one. The caller
   * passes the choices of the window (large, or compact for the dock, the PiP and the phone);
   * a layout the window does not offer falls back to automatic.
   */
  layoutChoice?: CallLayoutChoices;
  /** Bumps on every picker selection (even the same id): leaves a tile focus. */
  layoutSelectionNonce?: number;
  /**
   * Draggable pane ratios (0–1) of the share layouts. Persisted in parent.
   * Ignored when `layout !== 'fullView'`.
   */
  fullViewPaneSplit?: Record<CallFullViewPaneSplit, number>;
  onFullViewPaneSplitChange?: (
    which: CallFullViewPaneSplit,
    value: number,
  ) => void;
  /** The dock is in the Document PiP window (compact tile chrome). */
  isDocumentPipOpen?: boolean;
  /**
   * Parent-known phone layout (e.g. global dock). Avoids waiting on
   * {@link useIsMobile} hydration before applying the phone tile chrome.
   */
  panelMobileLayout?: boolean;
  /**
   * Floating chrome over the canvas (header, notices, controls bar), in canvas px: tile labels
   * and badges move out of its way (#2597).
   */
  chromeObstacles?: readonly CallRect[];
  /**
   * Room kept free inside the canvas, per edge: a future side panel on the right. The floating
   * chrome (header, bar) takes no room: tiles run under it and their labels move.
   */
  reservedInsets?: {
    top?: number;
    right?: number;
    bottom?: number;
    left?: number;
  };
};

const NO_OBSTACLES: readonly CallRect[] = [];

/** Room member Matrix avatar → HTTP for `<img>` in call tiles (no media auth). */
function matrixMemberAvatarSquareForCall(
  client: MatrixClient | null,
  roomId: string | null,
  userId: string | undefined,
  px: number,
): string | undefined {
  if (!client || !roomId || !userId) return undefined;
  const room = client.getRoom(roomId);
  const member = room?.getMember(userId);
  if (!member) return undefined;
  const mxc = member.getMxcAvatarUrl();
  if (!mxc || !mxc.startsWith('mxc://')) return undefined;
  return (
    client.mxcUrlToHttp(mxc, px, px, 'crop', true, false, false) ?? undefined
  );
}

export type CallStageContentModel = {
  kind: 'main';
  isVideoCall: boolean;
  userMediaFeeds: CallFeed[];
  shareFeeds: CallFeed[];
  hasLocalWebcam: boolean;
  remoteUserMedia: CallFeed[];
  localUserMedia: CallFeed[];
};

/**
 * Pure function of already-built feeds (see `useCallFeeds`): what the stage shows. It never
 * builds feeds, so calling it cannot leak listeners.
 */
export function getHumanChatPanelCallStageModel(
  feeds: CallFeedSnapshot,
  hasLiveKitRoom: boolean,
  callKind: 'audio' | 'video' | null,
  isLocalVideoMuted: boolean,
  callState: SpaceGroupCallState,
): CallStageContentModel | null {
  if (callState !== 'connected' || !hasLiveKitRoom) {
    return null;
  }
  if (callKind !== 'video' && callKind !== 'audio') {
    return null;
  }
  const { userMediaFeeds, screenshareFeeds: shareFeeds } = feeds;
  const isVideoCall = callKind === 'video';
  return {
    kind: 'main',
    isVideoCall,
    userMediaFeeds,
    shareFeeds,
    hasLocalWebcam: isVideoCall && !isLocalVideoMuted,
    remoteUserMedia: userMediaFeeds.filter((f) => !f.isLocal()),
    localUserMedia: userMediaFeeds.filter((f) => f.isLocal()),
  };
}

/**
 * Video tiles and remote audio from the LiveKit call feeds.
 * Use `layout: 'panel' | 'fullView' | 'hidden'`. One instance moves between the dock and the
 * large view: tiles are keyed by stable slots, so no layout change remounts their media.
 * @see voice-video-call-implementation-spec.md §3.4.2, §3.4.4, §3.5
 */
export function HumanChatPanelCallStage(props: HumanChatPanelCallStageProps) {
  const feeds = useCallFeeds(props.liveKitRoom, props.feedVersion);
  const hasRoom = props.liveKitRoom !== null;
  /** Kept between renders, so the audio sinks below rebuild only when the feeds or call change. */
  const model = useMemo(
    () =>
      getHumanChatPanelCallStageModel(
        feeds,
        hasRoom,
        props.callKind,
        props.isLocalVideoMuted,
        props.callState,
      ),
    [feeds, hasRoom, props.callKind, props.isLocalVideoMuted, props.callState],
  );

  /**
   * Remote audio lives above every stage state (hidden or not): it stays mounted for as long as
   * the call is connected, so a layout or share change never cuts the sound.
   */
  const sinkEntries = useMemo(
    () =>
      model
        ? buildRemoteCallAudioSinkEntries(
            model.userMediaFeeds,
            model.shareFeeds,
            props.currentUserId,
          )
        : [],
    [model, props.currentUserId],
  );

  /** A participant who left keeps their `<audio>` (no source) for the slot grace. */
  const retainedSinkEntries = useRetainedCallAudioSinkEntries(
    sinkEntries,
    model !== null,
  );

  return (
    <>
      <CallRemoteAudioSinks entries={retainedSinkEntries} />
      {model && props.layout !== 'hidden' ? (
        <HumanChatPanelCallStageMain {...props} model={model} />
      ) : null}
    </>
  );
}

/** One tile of the flat stage list; `key` is the React key and the solver item id. */
type StageTile =
  | { key: string; kind: 'share'; feed: CallFeed }
  | {
      key: string;
      kind: 'camera';
      feed: CallFeed;
      /**
       * The participant left within the slot grace: the tile keeps their last feed (the same
       * `<video>`) with a reconnecting state until they are back or the grace ends.
       */
      reconnecting?: boolean;
    }
  | { key: string; kind: 'placeholder'; userId: string };

/**
 * Stable tile slots (see `call-tile-slots.ts`): a slot key never changes while its participant
 * is in the call, through a full reconnect (new identity within the grace) or when a roster
 * placeholder becomes the real feed.
 */
function useTileSlots(
  participants: readonly SlotParticipant[],
  rosterUserIds: readonly string[] | null,
): TileSlot[] {
  /** The last committed state; render only reads it (a discarded render changes nothing). */
  const committedRef = useRef(INITIAL_TILE_SLOTS);
  /** Re-runs the reducer when a vacant slot's grace ends without any other change. */
  const [graceTick, bumpGraceTick] = useReducer((n: number) => n + 1, 0);
  const signature = `${participants
    .map((p) => `${p.identity}|${p.userId}|${p.hasFeed ? 1 : 0}`)
    .join(',')}#${rosterUserIds === null ? '?' : rosterUserIds.join(',')}`;
  const state = useMemo(
    () =>
      reduceTileSlots(committedRef.current, {
        participants,
        rosterUserIds,
        now: Date.now(),
      }),
    // `signature` and `graceTick` stand for the inputs (the arrays are rebuilt every render).
    [signature, graceTick],
  );
  useLayoutEffect(() => {
    committedRef.current = state;
  }, [state]);

  useEffect(() => {
    const vacantSince = state.slots
      .map((slot) => slot.vacantSince)
      .filter((since): since is number => since !== null);
    if (vacantSince.length === 0) return;
    const due = Math.min(...vacantSince) + TILE_SLOT_GRACE_MS + 50 - Date.now();
    const timer = window.setTimeout(bumpGraceTick, Math.max(0, due));
    return () => window.clearTimeout(timer);
  }, [state]);

  return state.slots;
}

type StageSize = { w: number; h: number };

/**
 * Whole-pixel size of the stage canvas. Null until the first measurement (tiles stay mounted
 * but hidden until then). `resizing` is true while the size keeps changing (no transitions).
 */
function useStageSize(
  ref: RefObject<HTMLDivElement | null>,
  remeasureKey: unknown,
): { size: StageSize | null; resizing: boolean } {
  const [size, setSize] = useState<StageSize | null>(null);
  const [resizing, setResizing] = useState(true);
  const timerRef = useRef<number | undefined>(undefined);

  const apply = useCallback((width: number, height: number) => {
    const w = Math.max(0, Math.floor(width));
    const h = Math.max(0, Math.floor(height));
    setSize((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
    setResizing(true);
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setResizing(false), 200);
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    /** The dock host moves into the PiP window: measure there too, via its own resize event. */
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 || h > 0) apply(w, h);
    };
    measure();
    const view = el.ownerDocument.defaultView;
    view?.addEventListener('resize', measure);
    const Observer =
      (view as (Window & typeof globalThis) | null)?.ResizeObserver ??
      (typeof ResizeObserver !== 'undefined' ? ResizeObserver : undefined);
    const observer = Observer
      ? new Observer((entries) => {
          const rect = entries[entries.length - 1]?.contentRect;
          if (rect) apply(rect.width, rect.height);
        })
      : null;
    observer?.observe(el);
    return () => {
      view?.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [apply, ref, remeasureKey]);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  return { size, resizing };
}

const SPLIT_LABEL: Record<CallLayoutSplitKind, string> = {
  sideBySide: 'callPaneResizeSharePeople',
  filmstrip: 'callPaneResizeShareStrip',
  speakerOnTop: 'callPaneResizeSpeakerShare',
};

/** The split a share layout id would use (the stored ratio is read before solving). */
function splitKindForLayout(layout: CallLayoutId): CallLayoutSplitKind {
  if (layout === 'shareStrip') return 'filmstrip';
  if (layout === 'shareSpeaker') return 'speakerOnTop';
  return 'sideBySide';
}

/**
 * Where the divider between the two panes sits, as a fraction of the canvas (what the splitter
 * draws and reports), and back. The solver's ratio is of the inner box minus the gap.
 */
function dividerFraction(
  result: CallLayoutResult,
  shareKey: string | undefined,
  input: CallLayoutInput,
): number | null {
  if (!result.split || !shareKey) return null;
  const share = result.rects[shareKey];
  if (!share || !share.visible) return null;
  const half = input.gap / 2;
  if (result.split.orientation === 'vertical') {
    return input.width > 0 ? (share.x + share.w + half) / input.width : null;
  }
  const edge =
    result.split.kind === 'speakerOnTop'
      ? share.y - half
      : share.y + share.h + half;
  return input.height > 0 ? edge / input.height : null;
}

function ratioFromDividerFraction(
  fraction: number,
  orientation: 'vertical' | 'horizontal',
  input: CallLayoutInput,
): number {
  const vertical = orientation === 'vertical';
  const total = vertical ? input.width : input.height;
  const start = vertical ? input.insets.left : input.insets.top;
  const span =
    total -
    start -
    (vertical ? input.insets.right : input.insets.bottom) -
    input.gap;
  if (span <= 0) return fraction;
  return (fraction * total - start - input.gap / 2) / span;
}

/** Sidebar stage (no parent height): its height follows the tile count. */
function sidebarAspectRatio(count: number): string {
  if (count <= 2) return '16 / 9';
  if (count <= 4) return '4 / 3';
  return '1 / 1';
}

/** Hidden tiles may drop their video source after this, in big calls only. */
const HIDDEN_VIDEO_SUSPEND_MS = 10_000;
const HIDDEN_VIDEO_SUSPEND_MIN_TILES = 13;

type HumanChatPanelCallStageMainProps = HumanChatPanelCallStageProps & {
  model: CallStageContentModel;
};

function HumanChatPanelCallStageMain({
  model,
  client,
  roomId,
  isLocalVideoMuted,
  isMicrophoneMuted,
  isScreensharing,
  feedVersion,
  activeSpeakerKey,
  currentUserId,
  liveKitRoom,
  resolveMemberLabel,
  currentUserProfileAvatarUrl = null,
  inCallUserIds = null,
  remoteMediaStall = false,
  layout,
  panelVideoFit = 'cover',
  panelFlush = false,
  onRequestFullView,
  fullViewOpen = false,
  fullViewTriggerRef,
  layoutChoice = DEFAULT_CALL_LAYOUT_CHOICES,
  layoutSelectionNonce = 0,
  fullViewPaneSplit = DEFAULT_CALL_LAYOUT_SPLIT,
  onFullViewPaneSplitChange,
  isDocumentPipOpen = false,
  panelMobileLayout: panelMobileLayoutProp,
  getTileReactions,
  isAttentionShown,
  getAttentionOrder,
  isAway,
  getCallEnergy,
  chromeObstacles = NO_OBSTACLES,
  reservedInsets,
}: HumanChatPanelCallStageMainProps) {
  const t = useTranslations('HumanChatPanel');
  const labelId = useId();
  const isFull = layout === 'fullView';
  const isMobileViewport = useIsMobile() ?? false;
  const isPhonePanelLayout = panelMobileLayoutProp ?? isMobileViewport;
  /** The dock and the large view fill their parent; the sidebar sizes itself. */
  const fillParent = isFull || panelFlush;
  const { userMediaFeeds, remoteUserMedia, localUserMedia } = model;

  const { shareFeeds, presenterShareOnly } = resolveCallStageShareLayout({
    rawShareFeeds: model.shareFeeds,
    isScreensharing,
    isVideoCall: model.isVideoCall,
  });

  /** Remote participants first, then the local one (as before #2597); slots keep first-seen order. */
  const slotParticipants = useMemo<SlotParticipant[]>(
    () =>
      [...remoteUserMedia, ...localUserMedia].map((feed) => ({
        identity: feedIdentity(feed),
        userId: feed.userId?.trim() ?? '',
        hasFeed: true,
      })),
    [localUserMedia, remoteUserMedia],
  );
  /** `null` = roster unknown (not loaded): slots then wait the grace, no placeholders. */
  const rosterUserIds = useMemo(
    () =>
      inCallUserIds == null
        ? null
        : inCallUserIds.filter(
            (id): id is string => Boolean(id) && id !== currentUserId,
          ),
    [currentUserId, inCallUserIds],
  );
  const slots = useTileSlots(slotParticipants, rosterUserIds);
  /** Last live feed per slot (committed), shown while the slot waits for its participant. */
  const lastFeedsRef = useRef(new Map<string, CallFeed>());

  /**
   * ONE flat list, in an order that never changes for a tile already there (shares first, then
   * the slots in first-seen order): a reorder would move `<video>` nodes in the DOM.
   */
  const tiles = useMemo<StageTile[]>(() => {
    const byIdentity = new Map(userMediaFeeds.map((f) => [feedIdentity(f), f]));
    const out: StageTile[] = shareFeeds.map((feed) => ({
      key: `share:${feedKey(feed)}`,
      kind: 'share',
      feed,
    }));
    for (const slot of slots) {
      const feed = slot.identity ? byIdentity.get(slot.identity) : undefined;
      const lastFeed =
        !feed && slot.vacantSince !== null
          ? lastFeedsRef.current.get(slot.key)
          : undefined;
      out.push(
        feed
          ? { key: slot.key, kind: 'camera', feed }
          : lastFeed
          ? {
              key: slot.key,
              kind: 'camera',
              feed: lastFeed,
              reconnecting: true,
            }
          : { key: slot.key, kind: 'placeholder', userId: slot.userId },
      );
    }
    return out;
  }, [shareFeeds, slots, userMediaFeeds]);

  useLayoutEffect(() => {
    const last = lastFeedsRef.current;
    const live = new Set<string>();
    for (const tile of tiles) {
      if (tile.kind === 'share') continue;
      live.add(tile.key);
      if (tile.kind === 'camera' && !tile.reconnecting) {
        last.set(tile.key, tile.feed);
      }
    }
    for (const key of [...last.keys()]) {
      if (!live.has(key)) last.delete(key);
    }
  }, [tiles]);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  /** The mycelium's entrance: per entry into a large view or full screen, full once per call. */
  const myceliumIntro = useCallMyceliumIntroEntry(
    canvasRef,
    isFull,
    liveKitRoom,
  );
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [page, setPage] = useState(0);

  /**
   * Focus by a tile click (or its focus button) in every window that fills its parent: dock, PiP,
   * phone and the large views (not the old sidebar stage).
   */
  const canFocusTiles = fillParent;

  /** A picker selection (even of the same id) or a window change ends a tile focus. */
  useEffect(() => {
    setFocusKey(null);
  }, [layoutSelectionNonce, isFull]);

  useEffect(() => {
    if (!focusKey) return;
    /** The window the stage is in (the page, or the Document PiP window). */
    const view = canvasRef.current?.ownerDocument.defaultView ?? window;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      /** An Escape that closes a call menu or dialog is theirs, not the focus view's. */
      const target = event.target as Element | null;
      if (target?.closest?.('[role="menu"], [role="dialog"], [aria-modal]')) {
        return;
      }
      if (view.document.querySelector('[role="menu"]')) return;
      setFocusKey(null);
    };
    view.addEventListener('keydown', onKey);
    return () => view.removeEventListener('keydown', onKey);
    /**
     * `isDocumentPipOpen`: the portal host moves the mounted stage between the page and the PiP
     * window while the focus stays, so the listener follows it to the new window.
     */
  }, [focusKey, isDocumentPipOpen]);

  /** The focused tile left: a later return (share keys are reused) must not take over the stage. */
  const focusGone =
    focusKey !== null && !tiles.some((tile) => tile.key === focusKey);
  useEffect(() => {
    if (focusGone) setFocusKey(null);
  }, [focusGone]);

  const hasShareTile = tiles.some((tile) => tile.kind === 'share');
  /** The window's own list: the dock, the PiP and the phone offer the short one. */
  const windowChoice = sanitizeCallLayoutChoices(
    layoutChoice,
    isFull ? 'large' : 'compact',
  );
  const chosenLayout: CallLayoutId =
    focusKey && tiles.some((tile) => tile.key === focusKey)
      ? 'focus'
      : hasShareTile
      ? windowChoice.share
      : presenterShareOnly
      ? 'grid'
      : windowChoice.camera;

  useEffect(() => {
    setPage(0);
  }, [chosenLayout]);

  const activeId = useMemo(() => {
    if (!activeSpeakerKey) return null;
    const tile = tiles.find(
      (entry) =>
        entry.kind === 'camera' &&
        feedKeyForActive(entry.feed) === activeSpeakerKey,
    );
    return tile?.key ?? null;
  }, [activeSpeakerKey, tiles]);

  const { size, resizing } = useStageSize(canvasRef, isDocumentPipOpen);
  const [splitDragging, setSplitDragging] = useState(false);

  /** Gap 8 px large, 4 px compact; the outer padding equals the gap. */
  const gap = isFull ? 8 : 4;
  const inset = gap;
  const splitKind = splitKindForLayout(chosenLayout);
  const layoutInput: CallLayoutInput = {
    width: size?.w ?? 0,
    height: size?.h ?? 0,
    gap,
    insets: {
      top: inset + Math.max(0, reservedInsets?.top ?? 0),
      right: inset + Math.max(0, reservedInsets?.right ?? 0),
      bottom: inset + Math.max(0, reservedInsets?.bottom ?? 0),
      left: inset + Math.max(0, reservedInsets?.left ?? 0),
    },
    items: tiles.map(
      (tile): CallLayoutItem => ({
        id: tile.key,
        kind: tile.kind === 'share' ? 'share' : 'camera',
        isLocal: tile.kind === 'camera' && tile.feed.isLocal(),
      }),
    ),
    layout: chosenLayout,
    activeId,
    focusId: focusKey,
    page,
    compact: !isFull,
    splitRatio: isFull ? fullViewPaneSplit[splitKind] : undefined,
  };
  /**
   * The floating chrome reserves nothing (#2597 review): the tiles use the whole canvas and the
   * header and bar float on top; labels, badges and the pager move out of their way.
   */
  let result = solveCallLayout(layoutInput);
  /**
   * The mycelium lattice is really drawn (every visible tile a `main` of the lattice), not its grid
   * fallback on a small canvas: only then do tiles get a living edge instead of the speaker line.
   */
  const myceliumLattice =
    result.resolved === 'mycelium' &&
    Object.values(result.rects)
      .filter((r) => r.visible && r.w > 0 && r.h > 0)
      .every((r) => r.role === 'main');
  /**
   * Outside the drawn mycelium, Away people's tiles come after the others. Only the order the
   * solver sees changes: tiles keep their keys and slots.
   */
  const awayKeys = new Set(
    tiles
      .filter(
        (tile) =>
          tile.kind !== 'share' &&
          isAway?.(
            tile.kind === 'placeholder' ? tile.userId : tile.feed.userId,
          ),
      )
      .map((tile) => tile.key),
  );
  if (!myceliumLattice && awayKeys.size > 0) {
    layoutInput.items = [
      ...layoutInput.items.filter((item) => !awayKeys.has(item.id)),
      ...layoutInput.items.filter((item) => awayKeys.has(item.id)),
    ];
    result = solveCallLayout(layoutInput);
  }
  /**
   * Soft tiles (8 px large, 6 px compact), not on the drawn mycelium (its own look). Its grid
   * fallback on a small canvas looks like the grid (#2856).
   */
  const tileRadius = myceliumLattice ? 0 : isFull && !isDocumentPipOpen ? 8 : 6;

  const room: MatrixRoom | null =
    roomId && client ? client.getRoom(roomId) ?? null : null;

  const showExpand =
    layout === 'panel' &&
    !fullViewOpen &&
    !isDocumentPipOpen &&
    !isScreensharing &&
    onRequestFullView;
  const handleExpand = useCallback(() => {
    onRequestFullView?.();
  }, [onRequestFullView]);

  const shareTileKey = tiles.find((tile) => tile.kind === 'share')?.key;
  const divider = dividerFraction(result, shareTileKey, layoutInput);
  const animate = size !== null && !resizing && !splitDragging;
  const allowVideoSuspend = tiles.length >= HIDDEN_VIDEO_SUSPEND_MIN_TILES;

  /** Name of what a tile shows, for its keyboard focus action. */
  const tileName = (tile: StageTile): string => {
    if (tile.kind === 'placeholder') {
      return resolveMemberLabel(tile.userId) || t('callRemoteParticipant');
    }
    const person = tile.feed.isLocal()
      ? t('callYou')
      : resolveMemberLabel(tile.feed.userId) || t('callRemoteParticipant');
    return tile.kind === 'share'
      ? formatCallShareTileLabel(person, t('callScreenShare'))
      : person;
  };

  const reactionPropsFor = (userId: string | undefined) => ({
    reactions: getTileReactions?.(userId) ?? NO_CALL_TILE_REACTIONS,
    handRaised: isAttentionShown?.(userId) ?? false,
    raiseHandOrder: getAttentionOrder?.(userId) ?? null,
    away: isAway?.(userId) ?? false,
  });
  /** A living mycelium edge stands in for the tile's rings (lattice drawn, tile big enough). */
  const hasMyceliumEdge = (rect: CallLayoutRect | undefined) =>
    myceliumLattice && rect != null && callMyceliumHasSoftEdge(rect);
  /** States are per person, edges per slot: what each person's edge glows for. */
  const edgeStates: Record<string, CallTileEdgeKind> = {};
  if (myceliumLattice) {
    for (const tile of tiles) {
      if (tile.kind === 'share') continue;
      const userId =
        tile.kind === 'placeholder' ? tile.userId : tile.feed.userId;
      const { reactions, handRaised, away } = reactionPropsFor(userId);
      const state = away
        ? 'away'
        : resolveCallTileStateKind(reactions, handRaised);
      if (state) edgeStates[tile.key] = state;
      else if (reactions.flashId !== null) edgeStates[tile.key] = 'emoji';
    }
  }

  /** The full effects: only where the lattice is drawn, never in the PiP or on a phone. */
  const fullEffects =
    myceliumLattice && !isDocumentPipOpen && !isPhonePanelLayout;
  const effectTiles: CallMyceliumStateTile[] = [];
  const peopleInCall = new Set(inCallUserIds?.filter(Boolean));
  for (const tile of tiles) {
    if (tile.kind === 'share') continue;
    const userId = tile.kind === 'placeholder' ? tile.userId : tile.feed.userId;
    if (userId) peopleInCall.add(userId);
    const rect = result.rects[tile.key];
    if (!fullEffects || !rect?.visible || !hasMyceliumEdge(rect)) continue;
    const { reactions, handRaised, raiseHandOrder, away } =
      reactionPropsFor(userId);
    effectTiles.push({
      key: tile.key,
      rect: { x: rect.x, y: rect.y, w: rect.w, h: rect.h },
      mood: reactions.mood,
      attentionOrder: handRaised ? raiseHandOrder ?? 0 : null,
      away,
      emoji: reactions.emoji,
    });
  }

  const badgeColumnHeightOf = (tile: StageTile) => {
    if (tile.kind === 'share') return 0;
    const { reactions, handRaised, away } = reactionPropsFor(
      tile.kind === 'placeholder' ? tile.userId : tile.feed.userId,
    );
    return callTileBadgeColumnHeight(reactions, handRaised || away);
  };

  const renderTile = (
    tile: StageTile,
    rect: CallLayoutRect | undefined,
    badgeRoom: number | undefined,
  ) => {
    const offscreen = !rect || !rect.visible || size === null;
    /** Strip and small grid tiles get the compact chrome whatever the window. */
    const smallTile = Boolean(rect && (rect.w < 220 || rect.h < 150));
    if (tile.kind === 'placeholder') {
      return (
        <CallParticipantPlaceholderTile
          client={client}
          roomId={roomId}
          userId={tile.userId}
          currentUserId={currentUserId}
          currentUserProfileAvatarUrl={currentUserProfileAvatarUrl}
          isFullView={isFull}
          isPip={false}
          resolveMemberLabel={resolveMemberLabel}
          remoteMediaStall={remoteMediaStall}
          {...reactionPropsFor(tile.userId)}
          showStateRing={!hasMyceliumEdge(rect)}
          panelMobileLayout={isPhonePanelLayout}
          smallTile={smallTile}
          badgeRoom={badgeRoom}
          t={t}
        />
      );
    }
    const isShare = tile.kind === 'share';
    return (
      <CallFeedTile
        client={client}
        roomId={roomId}
        currentUserProfileAvatarUrl={currentUserProfileAvatarUrl}
        feed={tile.feed}
        isShare={isShare}
        panelMobileLayout={isPhonePanelLayout}
        isFullView={isFull}
        /** The person speaks, not their screen: a share tile never gets the speaker line. */
        isActiveSpeaker={
          !isShare &&
          !hasMyceliumEdge(rect) &&
          activeSpeakerKey != null &&
          activeSpeakerKey === feedKeyForActive(tile.feed)
        }
        smallTile={smallTile}
        badgeRoom={badgeRoom}
        /**
         * #2597: a camera fills its tile (the solver keeps tiles near 4:3..16:9, so little is
         * cropped); a screen share is never cropped.
         */
        panelVideoFit={isShare ? 'contain' : panelVideoFit}
        panelFlush={panelFlush}
        room={room}
        currentUserId={currentUserId}
        resolveMemberLabel={resolveMemberLabel}
        isMicrophoneMuted={isMicrophoneMuted}
        isLocalVideoMuted={isLocalVideoMuted}
        isDocumentPipOpen={isDocumentPipOpen}
        offscreen={offscreen}
        allowVideoSuspend={allowVideoSuspend}
        reconnecting={tile.kind === 'camera' && tile.reconnecting === true}
        {...(isShare ? {} : reactionPropsFor(tile.feed.userId))}
        showStateRing={!hasMyceliumEdge(rect)}
        t={t}
      />
    );
  };

  const tileStyle = (rect: CallLayoutRect | undefined): CSSProperties =>
    size && rect
      ? {
          position: 'absolute',
          left: rect.x,
          top: rect.y,
          width: rect.w,
          height: rect.h,
          visibility: rect.visible ? 'visible' : 'hidden',
        }
      : {
          position: 'absolute',
          left: 0,
          top: 0,
          width: '100%',
          height: '100%',
          visibility: 'hidden',
        };

  /**
   * The pager sits at the top centre, below the header (and a top bar): the bottom edge is the
   * bar's, and a pill over the strip would hide tiles.
   */
  /** Over what it pages: the strip when there is one, else the visible tiles. */
  const pager = (() => {
    if (!size || result.pageCount <= 1) return null;
    const visible = Object.values(result.rects).filter((r) => r.visible);
    const hasMain = visible.some((r) => r.role === 'main');
    const strip = visible.filter(
      (r) => r.role === 'strip' || (hasMain && r.role === 'grid'),
    );
    const box = strip.length > 0 ? strip : visible;
    if (box.length === 0) return null;
    const left = Math.min(...box.map((r) => r.x));
    const right = Math.max(...box.map((r) => r.x + r.w));
    const top = Math.min(...box.map((r) => r.y));
    const bottom = Math.max(...box.map((r) => r.y + r.h));
    return {
      left,
      width: right - left,
      top: resolveCallPagerTop({
        box: { left, right, top, bottom },
        obstacles: chromeObstacles,
        canvasHeight: size.h,
      }),
    };
  })();

  const pageLabel = t('callGalleryPage', {
    current: result.page + 1,
    total: result.pageCount,
  });

  return (
    <section
      className={cn(
        'relative w-full max-w-full',
        /** Ink canvas in both themes; the tiles carry their own ground. */
        isFull
          ? 'box-border flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-0 bg-[color:var(--hypha-ink,#040404)] p-0 text-zinc-50'
          : panelFlush
          ? 'box-border flex h-full min-h-0 w-full min-w-0 max-h-full shrink-0 flex-col overflow-hidden bg-[color:var(--hypha-ink,#040404)] p-0'
          : 'box-border flex min-h-0 w-full min-w-0 max-h-full shrink-0 flex-col overflow-hidden border-b border-border bg-[color:var(--hypha-ink,#040404)] p-0',
      )}
      role="region"
      aria-labelledby={labelId}
    >
      {showExpand && (
        <div className="absolute end-2 top-2 z-20">
          <button
            type="button"
            ref={fullViewTriggerRef}
            onClick={handleExpand}
            className={cn(
              'flex h-8 w-8 items-center justify-center rounded-full border border-border/80 bg-background/90 text-foreground shadow-sm ring-offset-background',
              'transition hover:bg-accent/90 focus-visible:outline focus-visible:ring-2 focus-visible:ring-ring',
              'motion-reduce:transition-none',
            )}
            aria-haspopup="dialog"
            aria-expanded={fullViewOpen}
            title={t('callFullView')}
            aria-label={t('callFullView')}
          >
            <Maximize2 className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}
      <CallTileStateStyles />
      <h2 id={labelId} className="sr-only">
        {isFull ? t('callFullView') : t('callStageLabel')}
      </h2>
      <div
        ref={canvasRef}
        data-call-stage-canvas=""
        data-call-layout={result.resolved}
        data-feed-tick={feedVersion}
        className={cn(
          'relative min-h-0 min-w-0 overflow-hidden',
          fillParent ? 'h-full w-full flex-1' : 'w-full',
        )}
        style={
          fillParent
            ? undefined
            : {
                aspectRatio: sidebarAspectRatio(tiles.length),
                maxHeight: 'min(52dvh, 520px)',
              }
        }
      >
        {/* Drawn behind the tiles (Step E). */}
        {result.resolved === 'mycelium' && size ? (
          <CallMyceliumLayer
            activeId={activeId}
            states={edgeStates}
            energy={fullEffects ? getCallEnergy : null}
            room={liveKitRoom}
            tiles={tiles}
            animate={animate}
            introGate={myceliumIntro.gate}
            introEntry={myceliumIntro.entry}
            introSession={myceliumIntro.session}
            rects={result.rects}
            width={size.w}
            height={size.h}
          />
        ) : null}
        {/* After the edges and before the tiles: under their badges and labels. */}
        {fullEffects && size ? (
          <CallMyceliumStateLayer
            tiles={effectTiles}
            people={peopleInCall.size}
            width={size.w}
            height={size.h}
            animate={animate}
          />
        ) : null}
        {tiles.map((tile) => {
          const rect = result.rects[tile.key];
          const offsets =
            size && rect && rect.visible
              ? resolveCallTileChromeOffsets(
                  rect,
                  chromeObstacles,
                  badgeColumnHeightOf(tile),
                )
              : NO_CALL_TILE_CHROME_OFFSETS;
          /** Drawn mycelium: the rim of the picture fades out, so labels and badges move in. */
          const rim =
            myceliumLattice && size && rect?.visible
              ? callMyceliumChromeInset(rect)
              : 0;
          return (
            <div
              key={tile.key}
              data-call-tile={tile.kind}
              data-call-tile-away={awayKeys.has(tile.key) ? '' : undefined}
              data-call-tile-role={size && rect ? rect.role : 'unmeasured'}
              /** A click shows only this tile (local); Esc or the picker leaves it. */
              data-call-interactive={canFocusTiles ? '' : undefined}
              title={canFocusTiles ? t('callLayoutFocusThisTile') : undefined}
              onClick={
                canFocusTiles
                  ? (event) => {
                      /** A control inside the tile (quality badge) is not a focus click. */
                      if (
                        (event.target as Element).closest(
                          'button, a, [data-call-badge-control]',
                        )
                      ) {
                        return;
                      }
                      setFocusKey((prev) =>
                        prev === tile.key ? null : tile.key,
                      );
                    }
                  : undefined
              }
              /**
               * Rounded with `overflow: hidden` on this wrapper, never a transform or a filter (a
               * `<video>` under one does not paint in Safari).
               */
              className={cn(
                'group/tile flex min-h-0 min-w-0 flex-col overflow-hidden',
                canFocusTiles && 'cursor-pointer',
                animate &&
                  'transition-[left,top,width,height] duration-[240ms] ease-out motion-reduce:transition-none',
              )}
              style={{
                ...tileStyle(rect),
                borderRadius: tileRadius || undefined,
                ['--call-tile-radius' as string]: `${tileRadius}px`,
                ['--call-tile-chip-radius' as string]:
                  tileRadius > 0 || rim > 0 ? '4px' : undefined,
                ['--call-tile-chrome-bottom' as string]: `${
                  offsets.bottom + rim
                }px`,
                ['--call-tile-chrome-start' as string]: `${
                  offsets.start + rim
                }px`,
                ['--call-tile-chrome-top' as string]: `${offsets.top + rim}px`,
                ['--call-tile-chrome-badge-start' as string]: `${
                  offsets.badgeStart + rim
                }px`,
                ['--call-tile-chrome-badge-end' as string]: `${
                  offsets.badgeEnd + rim
                }px`,
              }}
            >
              {renderTile(
                tile,
                rect,
                rect && rect.h - offsets.top - offsets.bottom - 2 * rim,
              )}
              {tileRadius > 0 ? (
                /** 1 px inner hairline, drawn over the picture (an inset shadow takes no room). */
                <span
                  aria-hidden
                  data-call-tile-hairline=""
                  className="pointer-events-none absolute inset-0 z-[8] rounded-[inherit] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.08)]"
                />
              ) : null}
              {canFocusTiles ? (
                /**
                 * The keyboard path to "show only this tile" (the tile click stays): a named
                 * button, shown on hover and on keyboard focus.
                 */
                <button
                  type="button"
                  data-call-interactive=""
                  data-call-tile-focus-action=""
                  aria-label={
                    focusKey === tile.key
                      ? t('callLayoutShowAll')
                      : t('callLayoutFocusOn', { name: tileName(tile) })
                  }
                  title={
                    focusKey === tile.key
                      ? t('callLayoutShowAll')
                      : t('callLayoutFocusOn', { name: tileName(tile) })
                  }
                  aria-pressed={focusKey === tile.key}
                  onClick={() =>
                    setFocusKey((prev) => (prev === tile.key ? null : tile.key))
                  }
                  className="absolute inset-x-0 z-20 mx-auto inline-flex h-[28px] w-[28px] items-center justify-center rounded-[var(--call-tile-chip-radius,0px)] border border-white/12 bg-black/55 text-white opacity-0 transition-opacity hover:bg-black/70 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 group-hover/tile:opacity-100 motion-reduce:transition-none"
                  style={{
                    top: 'calc(var(--call-tile-chrome-top, 0px) + 8px)',
                  }}
                >
                  {focusKey === tile.key ? (
                    <Minimize2 className="h-3.5 w-3.5" aria-hidden />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5" aria-hidden />
                  )}
                </button>
              ) : null}
            </div>
          );
        })}
        {isFull && onFullViewPaneSplitChange && result.split && divider != null
          ? (() => {
              const split = result.split;
              const orientation = split.orientation;
              return (
                <CallFullViewPaneSplitter
                  orientation={orientation}
                  containerRef={canvasRef}
                  onDragChange={setSplitDragging}
                  ratio={divider}
                  onRatioChange={(next) =>
                    onFullViewPaneSplitChange(
                      split.kind,
                      ratioFromDividerFraction(next, orientation, layoutInput),
                    )
                  }
                  aria-label={t(SPLIT_LABEL[split.kind])}
                />
              );
            })()
          : null}
        {pager ? (
          <div
            className="pointer-events-none absolute z-20 flex justify-center transition-[top] duration-200 ease-out motion-reduce:transition-none"
            style={{ top: pager.top, left: pager.left, width: pager.width }}
          >
            <div className="pointer-events-auto flex items-center gap-1 whitespace-nowrap border border-white/12 bg-black/55 px-1 py-0.5 text-[11px] text-zinc-100 backdrop-blur-sm">
              <button
                type="button"
                data-call-interactive=""
                className="rounded-md px-2 py-0.5 transition hover:bg-white/10 disabled:opacity-40 motion-reduce:transition-none"
                disabled={result.page <= 0}
                onClick={() => setPage(Math.max(0, result.page - 1))}
                aria-label={t('callGalleryPreviousPage')}
              >
                ‹
              </button>
              <span aria-live="polite">{pageLabel}</span>
              <button
                type="button"
                data-call-interactive=""
                className="rounded-md px-2 py-0.5 transition hover:bg-white/10 disabled:opacity-40 motion-reduce:transition-none"
                disabled={result.page >= result.pageCount - 1}
                onClick={() =>
                  setPage(Math.min(result.pageCount - 1, result.page + 1))
                }
                aria-label={t('callGalleryNextPage')}
              >
                ›
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** A member's name as their tile shows it: roster, then their Hypha profile. */
export function useCallParticipantName(
  room: MatrixRoom | null,
  userId: string,
  resolveMemberLabel: (userId: string | undefined) => string,
  fallback: string,
): {
  text: string;
  showSkeleton: boolean;
  hyphaAvatarUrl?: string;
  resolving: boolean;
} {
  const syncLabel = useMemo(() => {
    const roster = resolveMemberLabel(userId)?.trim();
    if (roster && !looksLikeTechnicalMatrixDisplayName(roster, userId)) {
      return roster;
    }
    const m = room?.getMember(userId) ?? null;
    if (m) return matrixMemberDisplayLabel(m, userId);
    return fallback;
  }, [room, userId, resolveMemberLabel, fallback]);

  const needsProfile = needsHyphaResolutionForCallLabel(syncLabel, userId);
  const canonicalSub = matrixUserIdToCanonicalPrivySub(userId);
  const needsMatrixLinkLookup = needsProfile && !canonicalSub;
  const { privyUserId: linkedSub, isLoading: loadingLink } =
    useUserPrivyIdByMatrixId({
      matrixUserId: needsMatrixLinkLookup ? userId : undefined,
    });
  const resolvedSub = canonicalSub ?? linkedSub;
  const { person, isLoading: loadingPerson } = usePersonBySub({
    sub: resolvedSub,
  });
  /** The Hypha profile is still being looked up: `text` may still change to the person's name. */
  const resolving =
    (needsProfile || syncLabel === fallback) &&
    (Boolean(loadingLink) || (Boolean(resolvedSub) && Boolean(loadingPerson)));

  const text = useMemo(() => {
    const fromPerson = person ? formatHyphaPersonName(person) : '';
    const matrixMemberLabel = (() => {
      const m = room?.getMember(userId) ?? null;
      if (m) return matrixMemberDisplayLabel(m, userId);
      return '';
    })();
    return resolveCallParticipantDisplayText({
      isPip: false,
      isLocalFeed: false,
      currentUserId: null,
      syncLabel,
      personName: fromPerson,
      matrixUserId: userId,
      matrixMemberLabel,
      fallback,
    });
  }, [room, userId, person, syncLabel, fallback]);

  const showSkeleton = false;
  const hyphaAvatarUrl = person?.avatarUrl?.trim() || undefined;

  return { text, showSkeleton, hyphaAvatarUrl, resolving };
}

function CallParticipantPlaceholderTile({
  client,
  roomId,
  userId,
  currentUserId,
  currentUserProfileAvatarUrl,
  isFullView,
  isPip,
  resolveMemberLabel,
  remoteMediaStall = false,
  reactions,
  handRaised = false,
  raiseHandOrder = null,
  away = false,
  showStateRing = true,
  panelMobileLayout = false,
  smallTile = false,
  badgeRoom,
  t,
}: {
  client: MatrixClient | null;
  roomId: string | null;
  userId: string;
  badgeRoom?: number;
  currentUserId: string | null;
  currentUserProfileAvatarUrl?: string | null;
  isFullView: boolean;
  isPip: boolean;
  resolveMemberLabel: (userId: string | undefined) => string;
  remoteMediaStall?: boolean;
  reactions: CallTileReactions;
  handRaised?: boolean;
  raiseHandOrder?: number | null;
  away?: boolean;
  /** False on a tile with a living mycelium edge, which shows the state instead. */
  showStateRing?: boolean;
  panelMobileLayout?: boolean;
  smallTile?: boolean;
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  const room: MatrixRoom | null =
    roomId && client ? client.getRoom(roomId) ?? null : null;
  const {
    text: label,
    showSkeleton,
    hyphaAvatarUrl,
  } = useCallParticipantName(
    room,
    userId,
    resolveMemberLabel,
    t('callRemoteParticipant'),
  );
  const px = isPip ? 48 : isFullView && !isPip ? 128 : 80;
  const avatarUrl =
    matrixMemberAvatarSquareForCall(client, roomId, userId, px) ??
    hyphaAvatarUrl ??
    (userId === currentUserId
      ? currentUserProfileAvatarUrl?.trim() || undefined
      : undefined);

  const statusLine = remoteMediaStall
    ? t('callRemoteParticipantMediaStalled')
    : t('callConnecting');
  const useMobilePlaceholderChrome =
    (panelMobileLayout && !isFullView && !isPip) || smallTile;
  const labelLayout = resolveCallFeedVideoParticipantLabelLayout({
    isFullView: isFullView && !smallTile,
    compactTileLayout: isPip || smallTile,
    panelMobileLayout,
  });
  const edge = labelLayout.edgePx;

  return (
    <div
      className={cn(
        'relative flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center overflow-hidden text-center text-zinc-50 [container-type:size]',
        CALL_TILE_QUIET_GROUND_CLASS,
        isPip || useMobilePlaceholderChrome ? 'gap-1.5 p-2' : 'gap-2.5 p-4',
      )}
      role="status"
      aria-busy={!remoteMediaStall}
      aria-label={`${label} — ${statusLine}`}
    >
      <CallTileThreadField seed={userId} />
      <CallTileSepia reactions={reactions} />
      <CallTileAwayShade away={away} />
      {showStateRing ? (
        <CallTileStateRing
          reactions={reactions}
          handRaised={handRaised}
          away={away}
        />
      ) : null}
      <div
        className="pointer-events-none absolute z-[9] flex items-start justify-end"
        style={{
          top: `calc(var(--call-tile-chrome-top, 0px) + ${
            edge + CALL_TILE_BADGE_EXTRA_INSET_PX
          }px)`,
          insetInlineStart: `calc(var(--call-tile-chrome-badge-start, 0px) + ${edge}px)`,
          insetInlineEnd: `calc(var(--call-tile-chrome-badge-end, 0px) + ${
            edge + CALL_TILE_BADGE_EXTRA_INSET_PX
          }px)`,
        }}
      >
        <CallTileStateBadges
          reactions={reactions}
          handRaised={handRaised}
          away={away}
          order={raiseHandOrder}
          compact={isPip || useMobilePlaceholderChrome}
          room={badgeRoom}
          t={t}
        />
      </div>
      <div
        data-call-tile-avatar=""
        className={cn(
          'relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/8 text-zinc-300 ring-1 ring-white/15 max-h-[34cqmin] max-w-[34cqmin]',
          isPip || useMobilePlaceholderChrome
            ? 'h-8 w-8'
            : isFullView
            ? 'h-20 w-20 sm:h-24 sm:w-24'
            : 'h-12 w-12',
        )}
      >
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt=""
            className="h-full w-full object-cover"
            loading="eager"
            decoding="async"
            referrerPolicy="no-referrer"
          />
        ) : (
          <User
            className={cn(
              isPip || useMobilePlaceholderChrome
                ? 'h-4 w-4'
                : isFullView
                ? 'h-10 w-10 sm:h-12 sm:w-12'
                : 'h-6 w-6',
            )}
            aria-hidden
          />
        )}
        {remoteMediaStall && useMobilePlaceholderChrome ? (
          /**
           * Small tile: the status line is screen-reader only, so a stall keeps a visible mark
           * (the tile's `aria-label` carries the text).
           */
          <div
            data-call-stall-indicator=""
            className="absolute inset-0 flex items-center justify-center rounded-full bg-black/55"
            title={statusLine}
          >
            <AlertTriangle
              className={cn('h-3.5 w-3.5', callAccentAlertOnDarkText)}
              strokeWidth={2.25}
              aria-hidden
            />
          </div>
        ) : null}
        {!remoteMediaStall ? (
          <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40">
            <Loader2
              className={cn(
                'animate-spin text-zinc-100 motion-reduce:animate-none',
                isPip || useMobilePlaceholderChrome ? 'h-3.5 w-3.5' : 'h-5 w-5',
              )}
              strokeWidth={2.25}
              aria-hidden
            />
          </div>
        ) : null}
      </div>
      <p
        className={cn(
          'relative max-w-[min(100%,18rem)]',
          useMobilePlaceholderChrome && 'sr-only',
          remoteMediaStall
            ? cn('font-medium', callAccentAlertOnDarkText)
            : 'text-zinc-400',
          isPip ? 'text-[9px]' : 'text-[11px]',
        )}
      >
        {statusLine}
      </p>
      <div
        className={labelLayout.barClass}
        style={callTileLabelChipStyle(edge)}
      >
        <span
          data-call-tile-name=""
          className={cn(
            'min-w-0 max-w-[min(14rem,60vw)] truncate',
            CALL_FEED_VIDEO_LABEL_NAME_CLASS,
          )}
        >
          {showSkeleton ? <Skeleton loading width={56} height={10} /> : label}
        </span>
      </div>
    </div>
  );
}

function formatHyphaPersonName(p: {
  name?: string | null;
  surname?: string | null;
  nickname?: string | null;
}): string {
  const full = [p.name, p.surname].filter(Boolean).join(' ').trim();
  if (full) return full;
  if (p.nickname?.trim()) return p.nickname.trim();
  return '';
}

/** Same rule as timeline headers: fetch Hypha Person when Matrix/roster label is still bridged-tech. */
function needsHyphaResolutionForCallLabel(
  profileLabel: string | undefined,
  matrixUserId: string | undefined,
): boolean {
  if (!matrixUserId?.trim()) return false;
  const l = profileLabel?.trim() ?? '';
  if (!l) return true;
  if (l === matrixUserId) return true;
  return needsHyphaProfileResolutionForMatrixLabel(l);
}

function useCallParticipantDisplayName(
  room: MatrixRoom | null,
  feed: CallFeed,
  currentUserId: string | null,
  resolveMemberLabel: (userId: string | undefined) => string,
  fallback: string,
  isPip: boolean,
  isShare: boolean,
  isAudioOnlyTile: boolean,
): { text: string; showSkeleton: boolean; hyphaAvatarUrl?: string } {
  const uid = feed.userId;
  const isLocalFeed = feed.isLocal();
  const [profileTimedOut, setProfileTimedOut] = useState(false);

  const syncLabel = useMemo(() => {
    if (isPip) return ''; // caller uses "You"
    if (isLocalFeed && currentUserId) {
      return resolveMemberLabel(currentUserId).trim();
    }
    /** Roster/Hypha merge first — avoid Privy slug from raw Matrix member displayname. */
    const roster = resolveMemberLabel(uid)?.trim();
    if (roster && !looksLikeTechnicalMatrixDisplayName(roster, uid)) {
      return roster;
    }
    const m = room?.getMember(uid) ?? null;
    if (m) return matrixMemberDisplayLabel(m, uid);
    return fallback;
  }, [
    room,
    uid,
    isLocalFeed,
    currentUserId,
    resolveMemberLabel,
    fallback,
    isPip,
    isShare,
  ]);

  const needsProfile =
    !isPip && !isLocalFeed && needsHyphaResolutionForCallLabel(syncLabel, uid);

  const canonicalSub = uid ? matrixUserIdToCanonicalPrivySub(uid) : null;
  const needsMatrixLinkLookup = needsProfile && !canonicalSub;
  const { privyUserId: linkedSub, isLoading: loadingLink } =
    useUserPrivyIdByMatrixId({
      matrixUserId: needsMatrixLinkLookup ? uid : undefined,
    });
  const resolvedSub = canonicalSub ?? linkedSub;
  const { person, isLoading: loadingPerson } = usePersonBySub({
    sub: resolvedSub,
  });

  useEffect(() => {
    setProfileTimedOut(false);
    if (!needsProfile) return;
    const timer = window.setTimeout(() => {
      setProfileTimedOut(true);
    }, CALL_PARTICIPANT_PROFILE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [needsProfile, uid]);

  const matrixMemberLabel = useMemo(() => {
    const m = room?.getMember(uid) ?? null;
    if (m) return matrixMemberDisplayLabel(m, uid);
    return '';
  }, [room, uid]);

  const text = useMemo(
    () =>
      resolveCallParticipantDisplayText({
        isPip,
        isLocalFeed,
        currentUserId,
        syncLabel,
        personName: person ? formatHyphaPersonName(person) : '',
        matrixUserId: uid,
        matrixMemberLabel,
        fallback,
      }),
    [
      isPip,
      isLocalFeed,
      currentUserId,
      syncLabel,
      person,
      uid,
      matrixMemberLabel,
      fallback,
    ],
  );

  const showSkeleton = shouldShowCallParticipantNameSkeleton({
    isPip,
    isShare,
    isAudioOnlyTile,
    needsProfile,
    loadingLink,
    loadingPerson,
    linkedSub,
    profileTimedOut,
  });

  const hyphaAvatarUrl = person?.avatarUrl?.trim() || undefined;

  return { text, showSkeleton, hyphaAvatarUrl };
}

const CallFeedTile = ({
  client,
  roomId,
  currentUserProfileAvatarUrl,
  feed,
  isShare = false,
  isPip = false,
  isActiveSpeaker = false,
  isFullView = false,
  panelVideoFit = 'cover',
  panelFlush = false,
  room,
  currentUserId,
  resolveMemberLabel,
  isMicrophoneMuted,
  isLocalVideoMuted,
  isDocumentPipOpen = false,
  reactions = NO_CALL_TILE_REACTIONS,
  handRaised = false,
  raiseHandOrder = null,
  away = false,
  showStateRing = true,
  panelMobileLayout = false,
  offscreen = false,
  allowVideoSuspend = false,
  smallTile = false,
  badgeRoom,
  reconnecting = false,
  t,
}: {
  client: MatrixClient | null;
  roomId: string | null;
  currentUserProfileAvatarUrl?: string | null;
  feed: CallFeed;
  badgeRoom?: number;
  /** The participant left within the slot grace: last feed plus a reconnecting state. */
  reconnecting?: boolean;
  panelMobileLayout?: boolean;
  /** A small tile (strip, dense grid): compact chrome. */
  smallTile?: boolean;
  /** Not visible in the current layout (other page, focus, unmeasured stage). */
  offscreen?: boolean;
  /** Big call: a tile offscreen for a while may drop its video source. */
  allowVideoSuspend?: boolean;
  isShare?: boolean;
  isPip?: boolean;
  isActiveSpeaker?: boolean;
  isFullView?: boolean;
  panelVideoFit?: 'cover' | 'contain';
  panelFlush?: boolean;
  room: MatrixRoom | null;
  currentUserId: string | null;
  resolveMemberLabel: (userId: string | undefined) => string;
  isMicrophoneMuted?: boolean;
  isLocalVideoMuted?: boolean;
  isDocumentPipOpen?: boolean;
  reactions?: CallTileReactions;
  handRaised?: boolean;
  raiseHandOrder?: number | null;
  away?: boolean;
  showStateRing?: boolean;
  t: (key: string, values?: Record<string, string | number>) => string;
}) => {
  const nameFallback = isShare
    ? t('callScreenShare')
    : t('callRemoteParticipant');
  return (
    <FeedContent
      client={client}
      roomId={roomId}
      room={room}
      currentUserId={currentUserId}
      currentUserProfileAvatarUrl={currentUserProfileAvatarUrl}
      feed={feed}
      isShare={isShare}
      isPip={isPip}
      isFullView={isFullView}
      isActiveSpeaker={isActiveSpeaker}
      resolveMemberLabel={resolveMemberLabel}
      nameFallback={nameFallback}
      panelVideoFit={panelVideoFit}
      panelFlush={panelFlush}
      isMicrophoneMuted={isMicrophoneMuted}
      isLocalVideoMuted={isLocalVideoMuted}
      isDocumentPipOpen={isDocumentPipOpen}
      reactions={reactions}
      handRaised={handRaised}
      raiseHandOrder={raiseHandOrder}
      away={away}
      showStateRing={showStateRing}
      panelMobileLayout={panelMobileLayout}
      offscreen={offscreen}
      allowVideoSuspend={allowVideoSuspend}
      smallTile={smallTile}
      badgeRoom={badgeRoom}
      reconnecting={reconnecting}
      t={t}
    />
  );
};

const FeedContent = ({
  client,
  roomId,
  room,
  currentUserId,
  currentUserProfileAvatarUrl,
  feed,
  isShare,
  isPip,
  isFullView,
  panelVideoFit,
  panelFlush,
  isActiveSpeaker,
  resolveMemberLabel,
  nameFallback,
  isMicrophoneMuted,
  isLocalVideoMuted,
  isDocumentPipOpen = false,
  reactions = NO_CALL_TILE_REACTIONS,
  handRaised = false,
  raiseHandOrder = null,
  away = false,
  showStateRing = true,
  panelMobileLayout = false,
  offscreen = false,
  allowVideoSuspend = false,
  smallTile = false,
  badgeRoom,
  reconnecting = false,
  t,
}: {
  client: MatrixClient | null;
  roomId: string | null;
  badgeRoom?: number;
  room: MatrixRoom | null;
  currentUserId: string | null;
  currentUserProfileAvatarUrl?: string | null;
  feed: CallFeed;
  panelMobileLayout?: boolean;
  isShare: boolean;
  isPip: boolean;
  isFullView: boolean;
  panelVideoFit: 'cover' | 'contain';
  panelFlush: boolean;
  isActiveSpeaker: boolean;
  resolveMemberLabel: (userId: string | undefined) => string;
  nameFallback: string;
  isMicrophoneMuted?: boolean;
  isLocalVideoMuted?: boolean;
  isDocumentPipOpen?: boolean;
  reactions?: CallTileReactions;
  handRaised?: boolean;
  raiseHandOrder?: number | null;
  away?: boolean;
  showStateRing?: boolean;
  offscreen?: boolean;
  allowVideoSuspend?: boolean;
  smallTile?: boolean;
  reconnecting?: boolean;
  t: (key: string, values?: Record<string, string | number>) => string;
}) => {
  const compactTileLayout = isPip || isDocumentPipOpen || smallTile;
  const audioScrimLayout = resolveCallFeedAudioScrimLayout({
    isPip: isPip || smallTile,
    isFullView,
    isDocumentPipOpen,
    panelMobileLayout,
  });
  const videoLabelLayout = resolveCallFeedVideoParticipantLabelLayout({
    isFullView,
    compactTileLayout,
    panelMobileLayout,
  });
  const audioMuted = feedReportsAudioMutedForTile(
    feed,
    isMicrophoneMuted,
    isShare,
    currentUserId,
  );
  const feedVideoOptions = {
    isShare,
    isLocalVideoMuted,
    currentUserId,
  };
  const liveVideoTrack = resolveCallFeedLiveVideoTrack(feed, feedVideoOptions);
  const hasVideo = liveVideoTrack !== null;
  /**
   * Remote screenshare tiles bind via LiveKit's own `track.attach()` instead of the
   * manually-rebuilt `MediaStream`, so `adaptiveStream` can see the rendered tile size and pick
   * simulcast layers accordingly (#2425). Camera tiles and local screenshare preview are
   * unaffected — they keep the existing `srcObject` path.
   */
  const remoteShareLiveKitTrack =
    isShare && !feed.isLocal() ? liveKitTrackFromCallFeed(feed) : undefined;
  const isAudioOnlyTile = !isShare && !hasVideo;
  const {
    text: resolvedName,
    showSkeleton,
    hyphaAvatarUrl,
  } = useCallParticipantDisplayName(
    room,
    feed,
    currentUserId,
    resolveMemberLabel,
    nameFallback,
    isPip,
    isShare,
    isAudioOnlyTile,
  );
  const shareOverlayLabel =
    isShare && !isPip
      ? formatCallShareTileLabel(resolvedName, nameFallback)
      : resolvedName;
  const overlayLabel = isPip ? t('callYou') : shareOverlayLabel;
  const ariaLabel =
    isShare && !isPip ? shareOverlayLabel : isPip ? t('callYou') : resolvedName;

  const ref = useRef<HTMLVideoElement | null>(null);
  const stream = feed.stream ?? null;
  const mirrorLocalPreview =
    Boolean(currentUserId && feed.userId === currentUserId) &&
    shouldMirrorCallFeedVideoForDisplay({
      isShare,
      isLocalFeed: feed.isLocal(),
      videoTrack: liveVideoTrack,
    });
  const warmingVideoTrack = hasWarmingCallFeedVideoTrack(
    feed,
    feedVideoOptions,
  );

  const [, rerenderOnFeed] = useReducer((n: number) => n + 1, 0);
  const [streamBindVersion, rebindStream] = useReducer((n: number) => n + 1, 0);
  const [videoSurfaceReady, setVideoSurfaceReady] = useState(false);
  /**
   * #2597: a tile is never unmounted when it leaves the layout. In a big call it drops its video
   * source after 10 s offscreen (the `<video>` node stays); it binds again when shown.
   */
  const [videoSuspended, setVideoSuspended] = useState(false);
  useEffect(() => {
    if (!offscreen || !allowVideoSuspend) {
      setVideoSuspended(false);
      return;
    }
    const timer = window.setTimeout(
      () => setVideoSuspended(true),
      HIDDEN_VIDEO_SUSPEND_MS,
    );
    return () => window.clearTimeout(timer);
  }, [offscreen, allowVideoSuspend]);

  useEffect(() => {
    setVideoSurfaceReady(false);
  }, [liveVideoTrack?.id, streamBindVersion, videoSuspended]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !liveVideoTrack || videoSuspended) return;

    if (remoteShareLiveKitTrack) {
      remoteShareLiveKitTrack.attach(el);
    } else {
      const videoStream = createCallFeedVideoStream(liveVideoTrack);
      el.srcObject = videoStream;
    }
    el.disablePictureInPicture = true;

    const markReady = () => {
      if (isCallFeedVideoSurfaceReady(el)) {
        setVideoSurfaceReady(true);
      }
    };

    const playVideo = () => {
      void el
        .play()
        .then(markReady)
        .catch((err) => {
          if (process.env.NODE_ENV === 'development') {
            console.debug('[CallFeedTile] video play rejected', err);
          }
          window.setTimeout(() => rebindStream(), 300);
        });
    };

    el.addEventListener('loadedmetadata', markReady);
    el.addEventListener('resize', markReady);
    el.addEventListener('loadeddata', markReady);

    let frameCallbackId: number | undefined;
    if ('requestVideoFrameCallback' in el) {
      frameCallbackId = el.requestVideoFrameCallback(() => {
        markReady();
      });
    }

    playVideo();
    const retryTimer = window.setInterval(() => {
      if (isCallFeedVideoSurfaceReady(el)) {
        setVideoSurfaceReady(true);
        return;
      }
      playVideo();
    }, 750);
    const giveUpTimer = window.setTimeout(() => {
      if (!isCallFeedVideoSurfaceReady(el)) {
        rebindStream();
      }
    }, 4000);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (el.clientWidth > 0 && el.clientHeight > 0) {
              playVideo();
              markReady();
            }
          })
        : null;
    resizeObserver?.observe(el);

    return () => {
      el.removeEventListener('loadedmetadata', markReady);
      el.removeEventListener('resize', markReady);
      el.removeEventListener('loadeddata', markReady);
      if (frameCallbackId != null && 'cancelVideoFrameCallback' in el) {
        el.cancelVideoFrameCallback(frameCallbackId);
      }
      window.clearInterval(retryTimer);
      window.clearTimeout(giveUpTimer);
      resizeObserver?.disconnect();
      if (remoteShareLiveKitTrack) {
        remoteShareLiveKitTrack.detach(el);
      } else {
        el.srcObject = null;
      }
    };
  }, [
    liveVideoTrack?.id,
    streamBindVersion,
    remoteShareLiveKitTrack,
    videoSuspended,
  ]);

  const showVideoElement = hasVideo && !warmingVideoTrack;
  /**
   * While reconnecting the `<video>` stays mounted even when the last track is gone, so the
   * returning track binds to the same node (the scrim covers it until it paints).
   */
  const videoMountedRef = useRef(false);
  /**
   * A node that was mounted stays through the warming state of a returning (live but still muted)
   * camera track, so the track binds to the same node once it unmutes; the scrim covers it until
   * it paints.
   */
  const mountVideoElement =
    showVideoElement ||
    reconnecting ||
    (videoMountedRef.current && warmingVideoTrack);
  /** Recorded after commit, so a render React throws away cannot change what stays mounted. */
  useLayoutEffect(() => {
    videoMountedRef.current = mountVideoElement;
  });
  const remoteShareChoice = useRemoteShareQualityChoice({
    getPublication: () => remotePublicationFromCallFeed(feed),
    shareKey: remotePublicationFromCallFeed(feed)?.trackSid,
  });
  const remoteShareQuality = useRemoteShareQuality({
    videoRef: ref,
    enabled: Boolean(remoteShareLiveKitTrack) && showVideoElement,
    trackKey: `${liveVideoTrack?.id ?? ''}:${streamBindVersion}`,
    getPublishedWidth: () => publishedDimensionsFromCallFeed(feed)?.width,
    getPublishedLayers: () =>
      remotePublicationFromCallFeed(feed)?.trackInfo?.layers ?? [],
    capWidth: remoteShareChoice.selectedLayer?.width,
  });
  usePublishShareQualityPicker({
    enabled: Boolean(remoteShareLiveKitTrack) && showVideoElement,
    shareKey: remotePublicationFromCallFeed(feed)?.trackSid,
    options: buildCallShareQualityOptions({
      layers: remoteShareQuality.layers,
      tileRequest: remoteShareQuality.tileRequest,
      receivedHeight: remoteShareQuality.receivedHeight,
    }),
    selectedId: remoteShareChoice.selectedId,
    select: remoteShareChoice.select,
    tileWidth: Math.round(remoteShareQuality.tileRequest.width),
  });
  /** Avatar until video paints — avoids black tiles while remote/local tracks warm up. */
  const showAudioScrim = !showVideoElement || !videoSurfaceReady;

  useEffect(() => {
    return registerCallPlaybackElement(ref.current);
  }, [hasVideo, liveVideoTrack?.id, streamBindVersion]);

  /**
   * Feed events only re-render: the `<video>` binds on the track id (effect above), so a mic
   * mute, a new stream around the same tracks or a speaking change never restarts the picture.
   * A rebind is for broken media only (play rejected, no frame after 4 s, hidden-tab resume).
   */
  useEffect(() => {
    const onFeedChange = () => {
      rerenderOnFeed();
    };
    feed.on(CallFeedEvent.NewStream, onFeedChange);
    feed.on(CallFeedEvent.Speaking, onFeedChange);
    const offVideoMute = onFeedVideoMute(feed, onFeedChange);
    const offAudioMute = onFeedAudioMute(feed, onFeedChange);
    return () => {
      feed.off(CallFeedEvent.NewStream, onFeedChange);
      feed.off(CallFeedEvent.Speaking, onFeedChange);
      offVideoMute();
      offAudioMute();
    };
  }, [feed]);

  useEffect(() => {
    if (!stream) return;
    const onTrackChange = () => {
      rerenderOnFeed();
    };
    stream.addEventListener('addtrack', onTrackChange);
    stream.addEventListener('removetrack', onTrackChange);
    for (const track of stream.getTracks()) {
      track.addEventListener('mute', onTrackChange);
      track.addEventListener('unmute', onTrackChange);
      track.addEventListener('ended', onTrackChange);
    }
    return () => {
      stream.removeEventListener('addtrack', onTrackChange);
      stream.removeEventListener('removetrack', onTrackChange);
      for (const track of stream.getTracks()) {
        track.removeEventListener('mute', onTrackChange);
        track.removeEventListener('unmute', onTrackChange);
        track.removeEventListener('ended', onTrackChange);
      }
    };
  }, [stream]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    /**
     * #2735: a rebind on every return blanked the tile (avatar scrim, new stream) even
     * when the video was still playing. Only resume or re-attach what is actually off.
     */
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      rerenderOnFeed();
      const el = ref.current;
      if (!el || !liveVideoTrack) return;
      const action = resolveCallMediaOnVisible({
        hasSource: el.srcObject != null,
        sourceIsCurrent: callMediaElementHasVideoTrack(el, liveVideoTrack.id),
        paused: el.paused,
      });
      if (action === 'none') return;
      if (action === 'play') {
        void el.play().catch(() => rebindStream());
        return;
      }
      rebindStream();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [liveVideoTrack?.id, remoteShareLiveKitTrack]);

  /** Analyse mic/remote line whenever the tile has a live audio track (not just Matrix `isSpeaking`, which lags and hid real levels). */
  const hasLiveAudioTrack =
    stream?.getAudioTracks().some((track) => track.readyState === 'live') ??
    false;
  const canVoiceWave =
    showAudioScrim &&
    !isShare &&
    !audioMuted &&
    hasLiveAudioTrack &&
    (feed.isLocal() || !feed.isAudioMuted());

  const tileAvatarSizePx = compactTileLayout
    ? 48
    : isFullView && !isPip
    ? 128
    : audioScrimLayout.panelDockTile
    ? 64
    : 80;
  const tileAvatarUrl = useMemo(() => {
    if (isShare) return undefined;
    if (feed.isLocal() && currentUserId) {
      const mxc = matrixMemberAvatarSquareForCall(
        client,
        roomId,
        currentUserId,
        tileAvatarSizePx,
      );
      if (mxc) return mxc;
      return currentUserProfileAvatarUrl?.trim() || hyphaAvatarUrl || undefined;
    }
    return (
      matrixMemberAvatarSquareForCall(
        client,
        roomId,
        feed.userId,
        tileAvatarSizePx,
      ) ?? hyphaAvatarUrl
    );
  }, [
    client,
    currentUserId,
    currentUserProfileAvatarUrl,
    feed,
    hyphaAvatarUrl,
    isShare,
    roomId,
    tileAvatarSizePx,
  ]);

  /** Follows the tile wrapper's radius (#2597: soft tiles; 0 in the mycelium layout). */
  const tileCornerClass = 'rounded-[var(--call-tile-radius,0px)]';
  /** 2 px inset line in the space accent, plus a short thread from one corner. */
  const activeSpeakerRingClass =
    'ring-2 ring-inset ring-[color:var(--space-accent,var(--color-accent-9))]';
  const chipEdge = videoLabelLayout.edgePx;
  /** The chrome offsets come from the tile wrapper (CSS variables): no re-render to move. */
  const labelStyle: CSSProperties = callTileLabelChipStyle(chipEdge);
  const badgeRowStyle: CSSProperties = {
    top: `calc(var(--call-tile-chrome-top, 0px) + ${
      chipEdge + CALL_TILE_BADGE_EXTRA_INSET_PX
    }px)`,
    insetInlineStart: `calc(var(--call-tile-chrome-badge-start, 0px) + ${chipEdge}px)`,
    insetInlineEnd: `calc(var(--call-tile-chrome-badge-end, 0px) + ${
      chipEdge + CALL_TILE_BADGE_EXTRA_INSET_PX
    }px)`,
  };
  const compactBadges = compactTileLayout || audioScrimLayout.panelDockTile;

  return (
    <div
      className={cn(
        /* Outer shell: no overflow clip — active-speaker ring renders above video. */
        'relative flex h-full min-h-0 w-full min-w-0 flex-1 flex-col bg-black',
      )}
    >
      <div
        className={cn(
          'relative min-h-0 min-w-0 flex-1 overflow-hidden bg-black',
          tileCornerClass,
        )}
      >
        {/* One badge row: connection and share quality at the start, the person's state at the end. */}
        <div
          data-call-tile-badges=""
          className="pointer-events-none absolute z-[9] flex items-start justify-between gap-1 transition-[top] duration-200 ease-out motion-reduce:transition-none"
          style={badgeRowStyle}
        >
          <div className="flex min-w-0 flex-wrap items-start gap-1">
            {!isShare && !feed.isLocal() ? (
              <CallConnectionQualityBadge
                participantSid={feed.deviceId}
                compact={compactBadges}
                positionClass="relative"
              />
            ) : null}
            {remoteShareLiveKitTrack && showVideoElement ? (
              <CallShareQualityOverlay
                phase={remoteShareQuality.phase}
                receivedWidth={remoteShareQuality.receivedWidth}
                receivedHeight={remoteShareQuality.receivedHeight}
                compact={compactBadges}
                inline
                t={t}
                reason={{
                  manualLabel: remoteShareChoice.selectedLayer
                    ? `${Math.round(remoteShareChoice.selectedLayer.height)}p`
                    : undefined,
                  limitedByNetwork: remoteShareQuality.limitedByNetwork,
                  senderSid: feed.deviceId,
                }}
              />
            ) : null}
          </div>
          <CallTileStateBadges
            reactions={reactions}
            handRaised={handRaised}
            away={away}
            order={raiseHandOrder}
            compact={compactBadges}
            room={badgeRoom}
            className="ms-auto"
            t={t}
          />
        </div>
        {isShare ? null : <CallTileSepia reactions={reactions} />}
        {isShare ? null : <CallTileAwayShade away={away} />}
        {mountVideoElement ? (
          <video
            ref={ref}
            data-hypha-call-feed-video=""
            className={cn(
              resolveCallFeedVideoSurfaceClassName({
                mirrorLocalPreview,
                showVideoSurface: videoSurfaceReady,
                isFullView,
                isPip,
                isShare,
                panelFlush,
                panelVideoFit,
                isLocalFeed: feed.isLocal(),
                isDocumentPipOpen,
              }),
              !videoSurfaceReady && 'opacity-0',
            )}
            autoPlay
            playsInline
            disablePictureInPicture
            disableRemotePlayback
            controlsList="nodownload noremoteplayback"
            muted
            aria-label={ariaLabel}
          />
        ) : null}
        {showAudioScrim ? (
          <div className={audioScrimLayout.scrimClass} aria-label={ariaLabel}>
            {/* Camera off: the avatar on a quiet ground with a very faint thread field. */}
            <CallTileThreadField seed={feed.userId ?? ''} />
            <div className={audioScrimLayout.contentClass}>
              <div
                className={audioScrimLayout.avatarClass}
                data-call-tile-avatar=""
              >
                {tileAvatarUrl ? (
                  <img
                    src={tileAvatarUrl}
                    alt=""
                    className="h-full w-full object-cover"
                    loading="eager"
                    decoding="async"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <User
                    className={audioScrimLayout.avatarIconClass}
                    aria-hidden
                  />
                )}
              </div>
              <CallAudioVoiceWaves
                mediaStream={stream}
                active={canVoiceWave}
                onDarkScrim
                size={audioScrimLayout.waveSize}
                className={audioScrimLayout.waveClass}
              />
            </div>
          </div>
        ) : null}
        {reconnecting ? (
          <div
            data-call-tile-reconnecting=""
            role="status"
            className="pointer-events-none absolute inset-0 z-[7] flex items-center justify-center bg-black/45"
          >
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-[var(--call-tile-chip-radius,0px)] border border-white/12 bg-black/60 px-2 py-1 text-zinc-100',
                compactBadges ? 'text-[10px]' : 'text-xs',
              )}
            >
              <Loader2
                className={cn(
                  'animate-spin motion-reduce:animate-none',
                  compactBadges ? 'h-3 w-3' : 'h-3.5 w-3.5',
                )}
                aria-hidden
              />
              <span className={cn(compactBadges && smallTile && 'sr-only')}>
                {t('callParticipantReconnecting')}
              </span>
            </span>
          </div>
        ) : null}
        {isActiveSpeaker && !away ? (
          <div
            data-call-active-speaker=""
            className={cn(
              'pointer-events-none absolute inset-0 z-[8]',
              tileCornerClass,
              activeSpeakerRingClass,
            )}
            aria-hidden
          >
            <div
              className="absolute end-0 transition-[bottom] duration-200 ease-out motion-reduce:transition-none"
              style={{ bottom: 'var(--call-tile-chrome-bottom, 0px)' }}
            >
              <CallTileSpeakerThread compact={compactBadges} />
            </div>
          </div>
        ) : null}
        {!isShare && showStateRing ? (
          <CallTileStateRing
            reactions={reactions}
            handRaised={handRaised}
            away={away}
            speaking={isActiveSpeaker}
          />
        ) : null}
        {/* The one label chip, bottom start: mic state, then the name. */}
        {!isPip ? (
          <div
            data-call-tile-label=""
            className={videoLabelLayout.barClass}
            style={labelStyle}
          >
            {audioMuted ? (
              <span
                className="inline-flex shrink-0 items-center text-rose-300"
                title={t('callParticipantMuted')}
              >
                <MicOff
                  className={compactBadges ? 'h-3 w-3' : 'h-3.5 w-3.5'}
                  strokeWidth={2}
                  aria-hidden
                />
                <span className="sr-only">{t('callParticipantMuted')}</span>
              </span>
            ) : null}
            <span
              data-call-tile-name=""
              className={cn(
                'min-w-0 max-w-[min(14rem,60vw)] truncate',
                CALL_FEED_VIDEO_LABEL_NAME_CLASS,
              )}
            >
              {showSkeleton ? (
                <Skeleton loading width={88} height={14} />
              ) : (
                overlayLabel
              )}
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
};
