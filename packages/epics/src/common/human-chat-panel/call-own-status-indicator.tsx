'use client';

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { CircleDashed, Loader2, Wifi, WifiLow, WifiOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type {
  CallOwnStatusLevel,
  CallOwnStatusReason,
} from '@hypha-platform/core/client';
import { cn } from '@hypha-platform/ui-utils';
import { useLocalCallConnectionStatus } from './call-connection-quality-context';

/**
 * #2863: how long the short label stays out after a status change. In + hold + out must stay
 * under the 3 s auto-hide of the call chrome (`CALL_CHROME_AUTO_HIDE_MS`), so the label is never
 * cut off by the chrome fading.
 */
export const CALL_OWN_STATUS_LABEL_MS = {
  in: 200,
  hold: 2_000,
  out: 200,
} as const;

/** One frame, so the label is rendered closed first and the transition has something to run. */
const LABEL_START_DELAY_MS = 20;

type Variant = 'default' | 'pip' | 'touch';

type LabelKey =
  | 'callOwnStatusLabelWeak'
  | 'callOwnStatusLabelLost'
  | 'callOwnStatusLabelReconnecting'
  | 'callOwnStatusLabelReconnected'
  | 'callOwnStatusLabelGood';

const TITLE_KEY = {
  good: 'callOwnStatusGood',
  weak: 'callOwnStatusWeak',
  lost: 'callOwnStatusLost',
  reconnecting: 'callOwnStatusReconnecting',
  unknown: 'callOwnStatusChecking',
} as const satisfies Record<CallOwnStatusLevel, string>;

const REASON_KEY = {
  scorePoor: 'callOwnStatusReasonScorePoor',
  scoreLost: 'callOwnStatusReasonScoreLost',
  offline: 'callOwnStatusReasonOffline',
  reconnecting: 'callOwnStatusReasonReconnecting',
  disconnected: 'callOwnStatusReasonDisconnected',
} as const satisfies Record<CallOwnStatusReason, string>;

const LEVEL_TEXT_CLASS: Record<CallOwnStatusLevel, string> = {
  good: 'text-emerald-400',
  weak: 'text-amber-300',
  lost: 'text-rose-400',
  reconnecting: 'text-amber-300',
  unknown: 'text-zinc-400',
};

const LEVEL_HALO_CLASS: Record<CallOwnStatusLevel, string> = {
  good: 'bg-emerald-400',
  weak: 'bg-amber-300',
  lost: 'bg-rose-400',
  reconnecting: 'bg-amber-300',
  unknown: 'bg-zinc-400',
};

/**
 * The short label for a change, null when none is wanted: never for "checking", and not when the
 * first score arrives at the start of a call (good after checking).
 */
export function ownStatusLabelKey(
  previous: CallOwnStatusLevel,
  next: CallOwnStatusLevel,
  /** The last problem seen since the status was last good (a "checking" phase can sit between). */
  lastBad: CallOwnStatusLevel | null = null,
): LabelKey | null {
  if (previous === next || next === 'unknown') return null;
  if (next === 'weak') return 'callOwnStatusLabelWeak';
  if (next === 'lost') return 'callOwnStatusLabelLost';
  if (next === 'reconnecting') return 'callOwnStatusLabelReconnecting';
  /** Good: a recovery from the problem before, also after checking (back online). */
  const from = previous === 'unknown' ? lastBad : previous;
  if (from === null || from === 'good' || from === 'unknown') return null;
  return from === 'weak'
    ? 'callOwnStatusLabelGood'
    : 'callOwnStatusLabelReconnected';
}

function isProblem(level: CallOwnStatusLevel | null): boolean {
  return level === 'weak' || level === 'lost' || level === 'reconnecting';
}

/** A change of the own status worth telling: it wakes the chrome, shows the label and is announced. */
export type CallOwnStatusChange = {
  seq: number;
  labelKey: LabelKey;
  level: CallOwnStatusLevel;
  /** When it happened (`Date.now()`), so an indicator mounted a moment later shows the rest of the label. */
  at: number;
};

/**
 * #2863: the one place that decides what counts as a change (used by the overlay, which outlives
 * the indicator when the call moves between the page and the PiP window). Not at the start of a
 * call, not for "checking", and a recovery after a checking phase still counts.
 */
export function useCallOwnStatusChange(
  level: CallOwnStatusLevel | null,
): CallOwnStatusChange | null {
  const previousRef = useRef<CallOwnStatusLevel | null>(level);
  const lastBadRef = useRef<CallOwnStatusLevel | null>(
    isProblem(level) ? level : null,
  );
  const [change, setChange] = useState<CallOwnStatusChange | null>(null);
  useEffect(() => {
    const previous = previousRef.current;
    previousRef.current = level;
    if (level === null) {
      lastBadRef.current = null;
      return;
    }
    const labelKey =
      previous === null
        ? null
        : ownStatusLabelKey(previous, level, lastBadRef.current);
    if (isProblem(level)) lastBadRef.current = level;
    else if (level === 'good') lastBadRef.current = null;
    if (labelKey) {
      setChange((current) => ({
        seq: (current?.seq ?? 0) + 1,
        labelKey,
        level,
        at: Date.now(),
      }));
    }
  }, [level]);
  return change;
}

/** Changes already announced: a remounted indicator (page <-> PiP) must not announce them again. */
const announcedChanges = new WeakSet<CallOwnStatusChange>();

function focusVisible(element: Element): boolean {
  try {
    return element.matches(':focus-visible');
  } catch {
    return false;
  }
}

function Glyph({
  level,
  iconClass,
  haloPx,
}: {
  level: CallOwnStatusLevel;
  iconClass: string;
  haloPx: number;
}) {
  const icon =
    level === 'good' ? (
      <Wifi className={iconClass} strokeWidth={2.4} aria-hidden />
    ) : level === 'weak' ? (
      <WifiLow className={iconClass} strokeWidth={2.4} aria-hidden />
    ) : level === 'lost' ? (
      <WifiOff className={iconClass} strokeWidth={2.4} aria-hidden />
    ) : level === 'reconnecting' ? (
      <Loader2
        className={cn(iconClass, 'motion-safe:animate-spin')}
        strokeWidth={2.4}
        aria-hidden
      />
    ) : (
      <CircleDashed className={iconClass} strokeWidth={2.4} aria-hidden />
    );
  return (
    <span
      className="relative inline-flex items-center justify-center"
      style={{ width: haloPx, height: haloPx }}
    >
      {level === 'weak' ? (
        <>
          {/** The pulse; reduced motion keeps a static ring so the state still reads. */}
          <span
            aria-hidden
            className={cn(
              'absolute inset-0 rounded-full opacity-40 motion-safe:animate-ping motion-safe:opacity-60',
              LEVEL_HALO_CLASS[level],
            )}
          />
          <span
            aria-hidden
            className={cn(
              'absolute inset-0 rounded-full opacity-25',
              LEVEL_HALO_CLASS[level],
            )}
          />
        </>
      ) : null}
      <span className="relative inline-flex">
        {icon}
        {level === 'weak' ? (
          <span
            aria-hidden
            className={cn(
              'absolute -end-[3px] -top-[3px] h-[6px] w-[6px] rounded-full ring-[1.5px] ring-black/70',
              LEVEL_HALO_CLASS[level],
            )}
          />
        ) : null}
      </span>
    </span>
  );
}

/**
 * #2863: the member's own connection status, in the top-right tools group of the call, left of
 * the window buttons. It reads as an indicator (no fill, a hairline divider), but is a real
 * button underneath so a keyboard and a screen reader can open the reasons.
 *
 * - Shape and colour per state (never colour only); weak pulses (not with reduced motion).
 * - On a change a short label slides out for about 2.4 s ("Weak connection", "Reconnecting…",
 *   "Reconnected"), always shorter than the chrome's 3 s hide time.
 * - Hover and keyboard focus (fine pointer) or a tap (touch) open a card with the active reasons
 *   as bullets. The card is rendered in the tree, not in a portal, so it also works inside the
 *   Document PiP window.
 * - A polite live region announces changes; losing the connection is announced assertively.
 */
export function CallOwnStatusIndicator({
  variant = 'default',
  withDivider = true,
  change = null,
}: {
  variant?: Variant;
  /** A hairline on its end side, when window buttons follow it. */
  withDivider?: boolean;
  /** The latest change, from `useCallOwnStatusChange` in a component that outlives this one. */
  change?: CallOwnStatusChange | null;
}) {
  const t = useTranslations('HumanChatPanel');
  const status = useLocalCallConnectionStatus();
  const level = status?.level ?? null;
  const reactId = useId();
  const descId = `${reactId}-desc`;
  const cardId = `${reactId}-card`;
  const rootRef = useRef<HTMLDivElement | null>(null);

  const [pinned, setPinned] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [focused, setFocused] = useState(false);
  const open = pinned || hovering || focused;

  const [label, setLabel] = useState<{
    key: LabelKey;
    level: CallOwnStatusLevel;
  } | null>(null);
  const [labelOpen, setLabelOpen] = useState(false);
  const [polite, setPolite] = useState('');
  const [assertive, setAssertive] = useState('');
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) clearTimeout(id);
    timersRef.current = [];
  }, []);
  useEffect(() => clearTimers, [clearTimers]);

  /**
   * A change: the label slides out, and a screen reader hears it once. Mounted in the middle of a
   * change (the call moved into the PiP), it shows what is left of the label and stays quiet.
   */
  /** The change this instance already handled: runs once per change, whatever else re-renders. */
  const handledChangeRef = useRef<CallOwnStatusChange | null>(null);
  useEffect(() => {
    if (!change || handledChangeRef.current === change) return;
    handledChangeRef.current = change;
    clearTimers();
    const { in: fadeIn, hold, out } = CALL_OWN_STATUS_LABEL_MS;
    const age = Math.max(0, Date.now() - change.at);
    const closeAt = LABEL_START_DELAY_MS + fadeIn + hold - age;
    const removeAt = closeAt + out;
    if (removeAt > 0) {
      setLabel({ key: change.labelKey, level: change.level });
      setLabelOpen(false);
      timersRef.current = [
        setTimeout(
          () => setLabelOpen(closeAt > 0),
          Math.max(0, LABEL_START_DELAY_MS - age),
        ),
        setTimeout(() => setLabelOpen(false), Math.max(0, closeAt)),
        setTimeout(() => setLabel(null), removeAt),
      ];
    } else {
      setLabel(null);
    }
    if (announcedChanges.has(change)) return;
    announcedChanges.add(change);
    const text =
      change.labelKey === 'callOwnStatusLabelReconnected'
        ? t('callOwnStatusLabelReconnected')
        : t(TITLE_KEY[change.level]);
    if (change.level === 'lost') {
      setPolite('');
      setAssertive(text);
    } else {
      setAssertive('');
      setPolite(text);
    }
  }, [change, clearTimers, t]);

  const closeAll = useCallback(() => {
    setPinned(false);
    setHovering(false);
    setFocused(false);
  }, []);

  /**
   * The document this indicator lives in. The dock keeps it mounted when the call moves into the
   * Document PiP window (a stable portal host), so the document is state, not read once.
   */
  const [ownerDoc, setOwnerDoc] = useState<Document | null>(null);
  useEffect(() => {
    const next = rootRef.current?.ownerDocument ?? null;
    setOwnerDoc((current) => (current === next ? current : next));
  });

  /** Esc closes the card; a tap or click outside closes a pinned one. */
  useEffect(() => {
    if (!open) return;
    const doc = ownerDoc;
    if (!doc) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeAll();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node | null)) {
        setPinned(false);
      }
    };
    doc.addEventListener('keydown', onKey);
    doc.addEventListener('pointerdown', onPointerDown);
    return () => {
      doc.removeEventListener('keydown', onKey);
      doc.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open, closeAll, ownerDoc]);

  if (!status || level === null) return null;

  const touch = variant === 'touch';
  const pip = variant === 'pip';
  const title = t(TITLE_KEY[level]);
  const reasonLines: string[] =
    status.reasons.length > 0
      ? status.reasons.map((reason) => t(REASON_KEY[reason]))
      : level === 'good'
      ? [t('callOwnStatusReasonGood')]
      : level === 'unknown'
      ? [t('callOwnStatusReasonChecking')]
      : [];

  const onPointerEnter = (event: ReactPointerEvent<HTMLElement>) => {
    /** A touch "enter" comes with the tap itself: the tap toggles, hover must not also open. */
    if (event.pointerType !== 'touch') setHovering(true);
  };

  return (
    <div
      ref={rootRef}
      data-no-dock-drag
      data-call-own-status={level}
      className={cn(
        'relative flex shrink-0 items-center',
        withDivider && 'me-px border-e border-white/15 pe-[3px]',
      )}
      onPointerEnter={onPointerEnter}
      onPointerLeave={() => setHovering(false)}
    >
      <button
        type="button"
        aria-label={title}
        aria-describedby={descId}
        aria-expanded={open}
        aria-controls={open ? cardId : undefined}
        onClick={() => {
          /** Toggles what is on screen: a card opened by hover or focus closes on click too. */
          if (open) closeAll();
          else setPinned(true);
        }}
        onFocus={(event) => {
          if (focusVisible(event.currentTarget)) setFocused(true);
        }}
        onBlur={() => setFocused(false)}
        className={cn(
          'relative inline-flex shrink-0 cursor-default items-center gap-1 rounded-[4px] border border-transparent bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70',
          pip
            ? 'h-[18px] min-w-[18px] justify-center px-[2px]'
            : touch
            ? 'h-[24px] min-w-[28px] justify-center px-[3px] after:absolute after:-inset-2 after:content-[""]'
            : 'h-[22px] min-w-[24px] justify-center px-[3px]',
          LEVEL_TEXT_CLASS[level],
        )}
      >
        <Glyph
          level={level}
          iconClass={
            pip ? 'h-3 w-3' : touch ? 'h-[18px] w-[18px]' : 'h-3.5 w-3.5'
          }
          haloPx={pip ? 16 : touch ? 22 : 18}
        />
        {label ? (
          <span
            data-call-own-status-label={label.key}
            className={cn(
              'overflow-hidden whitespace-nowrap font-semibold transition-[max-width,opacity] ease-out motion-reduce:transition-none',
              pip ? 'text-[9px]' : 'text-[11px]',
              LEVEL_TEXT_CLASS[label.level],
              labelOpen
                ? 'max-w-[10rem] opacity-100 pe-1'
                : 'max-w-0 opacity-0',
            )}
            style={{
              transitionDuration: `${CALL_OWN_STATUS_LABEL_MS.in}ms`,
            }}
          >
            {t(label.key)}
          </span>
        ) : null}
      </button>
      {/** What a screen reader reads on focus: the state and every active reason. */}
      <span id={descId} className="sr-only">
        {[title, ...reasonLines].join('. ')}
      </span>
      <span role="status" aria-live="polite" className="sr-only">
        {polite}
      </span>
      <span role="alert" aria-live="assertive" className="sr-only">
        {assertive}
      </span>
      {open ? (
        /** The padding bridges the gap to the button, so moving the pointer onto the card keeps it open. */
        <div className="absolute end-0 top-full z-[60] pt-2">
          <div
            id={cardId}
            data-call-own-status-card=""
            className={cn(
              'rounded-[10px] border border-white/15 bg-black/80 p-3 text-start text-[11.5px] leading-snug text-white shadow-[0_12px_32px_-12px_rgba(0,0,0,0.7)] backdrop-blur-md backdrop-saturate-150',
              touch ? 'w-[min(300px,calc(100vw-16px))]' : 'w-[232px]',
            )}
          >
            <p
              className={cn(
                'flex items-center gap-1.5 text-xs font-semibold',
                LEVEL_TEXT_CLASS[level],
              )}
            >
              <span
                aria-hidden
                className={cn(
                  'h-[7px] w-[7px] rounded-full',
                  LEVEL_HALO_CLASS[level],
                )}
              />
              {title}
            </p>
            {reasonLines.length > 0 ? (
              <ul className="mt-1.5 list-disc space-y-0.5 ps-4 text-white/90">
                {reasonLines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
