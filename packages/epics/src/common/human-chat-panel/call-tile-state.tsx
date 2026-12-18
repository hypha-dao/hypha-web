'use client';

import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
} from 'react';
import {
  CALL_EMOJI_REACTION_MS,
  CALL_MOOD_MS,
  type CallMood,
} from '@hypha-platform/core/client';
import { cn } from '@hypha-platform/ui-utils';
import { CallStateIcon } from './call-state-icons';
import { CALL_TILE_BADGE_EXTRA_INSET_PX } from './call-surface-chrome';
import type { CallTileReactions } from './use-call-reactions';

/**
 * #2857: what a call tile shows of its person's reactions and statuses: the badge stack, the state
 * ring and the sepia of Discouraged. Every animation is CSS; with reduced motion nothing moves and
 * the badges, the ring colors and the sepia stay.
 */

/** A state that holds the tile: a running mood, or else Attention. */
export type CallTileStateKind = CallMood | 'attention';

/** What a mycelium edge can show: a state, or the short white flash after an emoji. */
export type CallTileEdgeKind = CallTileStateKind | 'emoji' | 'away';

export const CALL_TILE_STATE_COLORS: Readonly<
  Record<CallTileEdgeKind, string>
> = {
  emoji: '#ffffff',
  attention: '#fde047',
  energized: '#4ade80',
  discouraged: '#b8a48c',
  tension: '#fb4d5f',
  away: '#d4d4d8',
};

/** A mood shows over Attention for as long as it runs. */
export function resolveCallTileStateKind(
  reactions: CallTileReactions,
  handRaised: boolean,
): CallTileStateKind | null {
  return reactions.mood?.kind ?? (handRaised ? 'attention' : null);
}

/**
 * How strongly a mycelium edge glows for a state, without anybody talking. `tSeconds` is null
 * where nothing may move (reduced motion).
 */
export function callTileStateLift(
  kind: CallTileEdgeKind,
  tSeconds: number | null,
): number {
  switch (kind) {
    case 'emoji':
      return 0.5;
    case 'energized':
      return 0.42 + (tSeconds === null ? 0 : 0.06 * Math.sin(2.4 * tSeconds));
    case 'tension':
      return 0.6 + (tSeconds === null ? 0 : 0.06 * Math.sin(2.1 * tSeconds));
    case 'discouraged':
      return 0.08;
    case 'attention':
      return 0.3;
    case 'away':
      return 0;
  }
}

const CSS = `
.hypha-call-state-badge { display:inline-flex; align-items:center; justify-content:center; gap:3px;
  background:rgba(0,0,0,.7); border-radius:var(--call-tile-chip-radius,4px);
  padding:4px; color:#fff; line-height:1; }
.hypha-call-state-badge[data-compact] { padding:2px; }
.hypha-call-state-badge[data-badge=attention] { color:#fde047; padding:3px 6px; }
.hypha-call-state-badge[data-badge=attention][data-compact] { padding:2px 4px; }
.hypha-call-state-badge[data-badge=attention] b { font-size:10px; font-weight:600; font-variant-numeric:tabular-nums; color:#fff; }
.hypha-call-state-badge[data-badge=emoji] { width:24px; height:24px; padding:0; font-size:15px;
  animation: hypha-call-badge-in 260ms cubic-bezier(.22,1,.36,1) both,
             hypha-call-emoji-pulse 1.6s ease-in-out 260ms infinite,
             hypha-call-badge-out 300ms ease-in ${
               CALL_EMOJI_REACTION_MS - 300
             }ms forwards; }
.hypha-call-state-badge[data-badge=emoji][data-compact] { width:20px; height:20px; font-size:11px; }
.hypha-call-state-badge[data-badge=away] { color:#d4d4d8;
  animation: hypha-call-badge-in 260ms cubic-bezier(.22,1,.36,1) both; }
.hypha-call-state-badge[data-badge=mood] {
  animation: hypha-call-badge-in 260ms cubic-bezier(.22,1,.36,1) both,
             hypha-call-badge-out 300ms ease-in ${
               CALL_MOOD_MS - 300
             }ms forwards; }
@keyframes hypha-call-badge-in  { from { opacity:0; transform:scale(.6) } to { opacity:1; transform:none } }
@keyframes hypha-call-badge-out { to { opacity:0; transform:scale(.7) } }
@keyframes hypha-call-emoji-pulse { 0%,100% { transform:scale(1) } 50% { transform:scale(1.12) } }

.hypha-call-state-ring { position:absolute; inset:var(--ring-inset,0px); pointer-events:none; z-index:8;
  border-radius:max(0px, calc(var(--call-tile-radius,0px) - var(--ring-inset,0px))); }
.hypha-call-state-ring[data-speaking] { --ring-inset:3px; }
.hypha-call-state-ring::before { content:''; position:absolute; inset:0; border-radius:inherit; padding:2px;
  background:var(--ring-paint); background-size:100% 300%;
  -webkit-mask:linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
  -webkit-mask-composite:xor;
  mask:linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0); }
.hypha-call-state-ring::after { content:''; position:absolute; inset:0; border-radius:inherit; }
.hypha-call-state-ring[data-kind=attention] { --ring-paint:linear-gradient(#fde047,#fde047); }
.hypha-call-state-ring[data-kind=attention]::after { box-shadow:inset 0 0 22px 0 color-mix(in srgb,#fde047 55%,transparent);
  animation:hypha-call-ring-breathe 2.4s ease-in-out infinite; }
.hypha-call-state-ring[data-kind=energized] { --ring-paint:linear-gradient(to top,#16a34a 0%,#4ade80 30%,#d9f99d 50%,#4ade80 70%,#16a34a 100%); }
.hypha-call-state-ring[data-kind=energized]::before { animation:hypha-call-ring-up 2.2s linear infinite; }
.hypha-call-state-ring[data-kind=energized]::after { box-shadow:inset 0 0 18px 0 color-mix(in srgb,#4ade80 40%,transparent);
  animation:hypha-call-ring-breathe 2.2s ease-in-out infinite; }
.hypha-call-state-ring[data-kind=discouraged] { --ring-paint:linear-gradient(to bottom,#6b5d4d 0%,#b8a48c 35%,#e0d3c0 50%,#b8a48c 65%,#6b5d4d 100%); }
.hypha-call-state-ring[data-kind=discouraged]::before { animation:hypha-call-ring-down 6s linear infinite; }
.hypha-call-state-ring[data-kind=tension] { --ring-paint:linear-gradient(#fb4d5f,#fb4d5f); }
.hypha-call-state-ring[data-kind=tension]::before { animation:hypha-call-ring-flicker 900ms steps(1) infinite; }
.hypha-call-state-ring[data-kind=tension]::after { box-shadow:inset 0 0 20px 0 color-mix(in srgb,#fb4d5f 55%,transparent);
  animation:hypha-call-ring-throb 620ms ease-in-out infinite; }
.hypha-call-state-ring[data-kind=emoji] { --ring-paint:linear-gradient(#fff,#fff); animation:hypha-call-ring-flash 900ms ease-out both; }
@keyframes hypha-call-ring-breathe { 0%,100% { opacity:.35 } 50% { opacity:1 } }
@keyframes hypha-call-ring-throb   { 0%,100% { opacity:.3 }  50% { opacity:1 } }
@keyframes hypha-call-ring-up      { from { background-position:0 0% }   to { background-position:0 100% } }
@keyframes hypha-call-ring-down    { from { background-position:0 100% } to { background-position:0 0% } }
@keyframes hypha-call-ring-flicker { 0%{opacity:1} 12%{opacity:.55} 20%{opacity:1} 47%{opacity:.7} 55%{opacity:1} 78%{opacity:.5} 84%{opacity:1} }
@keyframes hypha-call-ring-flash   { 0%{opacity:0} 20%{opacity:.9} 100%{opacity:0} }

.hypha-call-state-sepia { position:absolute; inset:0; pointer-events:none; z-index:3; border-radius:inherit;
  background:#8a5a2b; mix-blend-mode:color; opacity:0; transition:opacity 700ms ease; }
.hypha-call-state-sepia[data-on] { opacity:.65; }

/* Away: the color drains and the light goes off, clearly darker than anything Discouraged does. */
.hypha-call-state-away-grey, .hypha-call-state-away-dim { position:absolute; inset:0; pointer-events:none;
  border-radius:inherit; opacity:0; transition:opacity 500ms ease; }
.hypha-call-state-away-grey { z-index:4; background:#6b6b6b; mix-blend-mode:saturation; }
.hypha-call-state-away-dim { z-index:5; background:rgba(3,6,21,.55); }
.hypha-call-state-away-grey[data-on], .hypha-call-state-away-dim[data-on] { opacity:1; }
[data-call-tile-away] [data-call-tile-label] { color:rgba(250,250,250,.6); }
[data-call-tile-away] [data-call-tile-avatar] { opacity:.4; }
[data-mycelium-edge] { transition:opacity 500ms ease; }
[data-mycelium-edge][data-call-tile-state=away] { opacity:.12 !important; }

@media (prefers-reduced-motion: reduce) {
  .hypha-call-state-badge[data-badge], .hypha-call-state-ring[data-kind],
  .hypha-call-state-ring[data-kind]::before, .hypha-call-state-ring[data-kind]::after { animation:none; }
  .hypha-call-state-sepia, .hypha-call-state-away-grey, .hypha-call-state-away-dim,
  [data-mycelium-edge] { transition:none; }
}
`;

/** Once per stage, in the stage's own DOM, so it moves with it into the Document PiP window. */
export function CallTileStateStyles() {
  return <style data-call-tile-state-styles="">{CSS}</style>;
}

/**
 * A badge whose animations are timed from when its reaction started. CSS starts them over when the
 * element mounts (a placeholder became a video tile) and when it is moved (the stage going into the
 * Document PiP window, with no remount), so each start is put where the reaction is by now.
 */
function TimedBadge({
  startedAt,
  children,
  ...props
}: {
  startedAt: number;
  children: ReactNode;
} & Record<string, unknown>) {
  const ref = useRef<HTMLSpanElement | null>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const sync = () => {
      const elapsed = Date.now() - startedAt;
      for (const animation of node.getAnimations?.() ?? []) {
        const at = animation.currentTime;
        if (typeof at === 'number' && Math.abs(at - elapsed) > 200) {
          animation.currentTime = elapsed;
        }
      }
    };
    sync();
    node.addEventListener('animationstart', sync);
    return () => node.removeEventListener('animationstart', sync);
  }, [startedAt]);
  return (
    <span {...props} ref={ref} className="hypha-call-state-badge" role="img">
      {children}
    </span>
  );
}

const BADGE_GAP_PX = 4;
const BADGE_PX = 24;
const COMPACT_BADGE_PX = 20;

/** The stack's inset from the top of the tile (the largest chip edge plus the extra). */
const BADGE_STACK_TOP_INSET_PX = 8 + CALL_TILE_BADGE_EXTRA_INSET_PX;
/** The stack's own inset in the tile, top and bottom together. */
const BADGE_STACK_INSET_PX = BADGE_STACK_TOP_INSET_PX + 8;

/** How far down its tile a person's badges reach, at most (px; 0 without any). */
export function callTileBadgeColumnHeight(
  { mood, emoji }: CallTileReactions,
  /** The person holds a status badge: Attention or Away, which never show together. */
  hasStatus: boolean,
): number {
  const count = (hasStatus ? 1 : 0) + (mood ? 1 : 0) + emoji.length;
  return count === 0
    ? 0
    : BADGE_STACK_TOP_INSET_PX + count * (BADGE_PX + BADGE_GAP_PX);
}

/**
 * How many badges fit in this room down a tile. The newest emoji is kept first, then Attention,
 * the mood, and older emoji while there is room.
 */
function badgesThatFit(
  room: number | undefined,
  compact: boolean,
  handRaised: boolean,
  { mood, emoji }: CallTileReactions,
) {
  if (room === undefined) return { handRaised, mood, emoji };
  let slots = Math.max(
    1,
    Math.floor(
      (room - BADGE_STACK_INSET_PX + BADGE_GAP_PX) /
        ((compact ? COMPACT_BADGE_PX : BADGE_PX) + BADGE_GAP_PX),
    ),
  );
  const newest = emoji.length > 0 ? 1 : 0;
  slots -= newest;
  const attentionFits = handRaised && slots > 0;
  if (attentionFits) slots -= 1;
  const moodFits = mood !== null && slots > 0;
  if (moodFits) slots -= 1;
  return {
    handRaised: attentionFits,
    mood: moodFits ? mood : null,
    emoji: emoji.slice(Math.max(0, emoji.length - newest - slots)),
  };
}

/** Top to bottom: Attention with its place in line (or Away), the mood, the emoji. */
export function CallTileStateBadges({
  reactions,
  handRaised,
  away = false,
  order,
  compact,
  room,
  className,
  t,
}: {
  reactions: CallTileReactions;
  handRaised: boolean;
  away?: boolean;
  order: number | null;
  compact: boolean;
  /**
   * The tile's height in px left by the chrome over it, when known: badges that would not fit are
   * left out.
   */
  room?: number;
  className?: string;
  t: (key: string, values?: Record<string, string | number>) => string;
}) {
  /** Away takes the Attention badge's place. */
  const shown = badgesThatFit(room, compact, handRaised || away, reactions);
  const { mood, emoji } = shown;
  if (!shown.handRaised && !mood && emoji.length === 0) return null;
  const iconPx = compact ? 14 : 16;
  const attentionLabel =
    order != null
      ? t('callRaiseHandBadgeOrder', { order })
      : t('callRaiseHandBadge');
  return (
    <div
      data-call-tile-state-badges=""
      className={cn('flex shrink-0 flex-col items-end gap-[4px]', className)}
    >
      {shown.handRaised && away ? (
        <span
          className="hypha-call-state-badge"
          data-badge="away"
          data-compact={compact ? '' : undefined}
          role="img"
          aria-label={t('callReactAway')}
          title={t('callReactAway')}
        >
          <CallStateIcon kind="away" sizePx={iconPx} />
        </span>
      ) : shown.handRaised ? (
        <span
          className="hypha-call-state-badge"
          data-badge="attention"
          data-compact={compact ? '' : undefined}
          role="img"
          aria-label={attentionLabel}
          title={attentionLabel}
        >
          <CallStateIcon kind="attention" sizePx={iconPx} />
          {order != null ? <b>{order}</b> : null}
        </span>
      ) : null}
      {mood ? (
        <TimedBadge
          /** A new mood is a new badge: its animations start over. */
          key={`mood-${mood.id}`}
          startedAt={mood.startedAt}
          data-badge="mood"
          data-mood={mood.kind}
          data-compact={compact ? '' : undefined}
          aria-label={t(MOOD_LABEL_KEY[mood.kind])}
          title={t(MOOD_LABEL_KEY[mood.kind])}
        >
          <CallStateIcon kind={mood.kind} sizePx={iconPx} />
        </TimedBadge>
      ) : null}
      {emoji.map((entry) => (
        <TimedBadge
          key={`emoji-${entry.id}`}
          startedAt={entry.at}
          data-badge="emoji"
          data-compact={compact ? '' : undefined}
          aria-label={entry.emoji}
        >
          {entry.emoji}
        </TimedBadge>
      ))}
    </div>
  );
}

export const MOOD_LABEL_KEY: Readonly<Record<CallMood, string>> = {
  energized: 'callReactEnergized',
  discouraged: 'callReactDiscouraged',
  tension: 'callReactTension',
};

/**
 * The tile's ring: its state, or a short white one right after an emoji. Beside the speaker ring
 * it moves in, so both show.
 */
export function CallTileStateRing({
  reactions,
  handRaised,
  away = false,
  speaking = false,
  style,
}: {
  reactions: CallTileReactions;
  handRaised: boolean;
  /** An Away tile has no ring. */
  away?: boolean;
  speaking?: boolean;
  style?: CSSProperties;
}) {
  const state = resolveCallTileStateKind(reactions, handRaised);
  const kind = state ?? (reactions.flashId !== null ? 'emoji' : null);
  if (!kind || away) return null;
  return (
    <div
      /** Each emoji flashes anew. */
      key={kind === 'emoji' ? `emoji-${reactions.flashId}` : kind}
      aria-hidden
      className="hypha-call-state-ring"
      data-kind={kind}
      data-speaking={speaking ? '' : undefined}
      style={style}
    />
  );
}

/** Discouraged: over the picture or the camera-off scrim. Always mounted, so it can fade. */
export function CallTileSepia({ reactions }: { reactions: CallTileReactions }) {
  return (
    <div
      aria-hidden
      className="hypha-call-state-sepia"
      data-on={reactions.mood?.kind === 'discouraged' ? '' : undefined}
    />
  );
}

/** Away: grey and dark over the picture or the camera-off scrim. Always mounted, so it can fade. */
export function CallTileAwayShade({ away }: { away: boolean }) {
  return (
    <>
      <div
        aria-hidden
        className="hypha-call-state-away-grey"
        data-on={away ? '' : undefined}
      />
      <div
        aria-hidden
        className="hypha-call-state-away-dim"
        data-on={away ? '' : undefined}
      />
    </>
  );
}
