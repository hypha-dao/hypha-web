'use client';

import { useRef, useState, type RefObject } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Heart,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { CallMood } from '@hypha-platform/core/client';
import { useIsMobile } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { CALL_REACTION_EMOJIS } from './call-zoom-reaction-catalog';
import { CallStateIcon } from './call-state-icons';
import { MOOD_LABEL_KEY } from './call-tile-state';
import { callAccentToolbarHeartActive } from './call-accent-alert-styles';
import {
  callToolbarPopoverPositionClass,
  type CallToolbarPopoverSide,
} from './call-toolbar-popover';

/** Explicit px (the spacing tokens are remapped): the floating bar's button sizes. */
const FLOATING_TRIGGER_SIZE: Record<32 | 36 | 40 | 44, string> = {
  32: 'h-[32px] w-[32px] min-h-[32px] min-w-[32px]',
  36: 'h-[36px] w-[36px] min-h-[36px] min-w-[36px]',
  40: 'h-[40px] w-[40px] min-h-[40px] min-w-[40px]',
  44: 'h-[44px] w-[44px] min-h-[44px] min-w-[44px]',
};

/** The heart on the bar: the same glyph sizes as the other bar buttons. */
const FLOATING_HEART_SIZE: Record<32 | 36 | 40 | 44, string> = {
  32: 'h-[15px] w-[15px]',
  36: 'h-[16px] w-[16px]',
  40: 'h-[18px] w-[18px]',
  44: 'h-[19px] w-[19px]',
};

type HumanChatPanelCallReactPopoverProps = {
  disabled?: boolean;
  /** Emoji and moods need the own call membership to point at. */
  reactionsSendReady?: boolean;
  localHandRaised: boolean;
  localAway?: boolean;
  /** The own mood while it runs: the mood buttons wait it out. */
  localMood?: CallMood | null;
  /** The own emoji sends are at their limit for a moment. */
  localEmojiCapped?: boolean;
  onSendReaction: (emoji: string) => void;
  onSendMood?: (mood: CallMood) => void;
  onToggleRaiseHand: () => void;
  onToggleAway?: () => void;
  /** `floating`: the call surface's bar (light glyphs on dark glass). */
  variant?: 'inBanner' | 'floating';
  /** Floating bar button size. */
  buttonPx?: 32 | 36 | 40 | 44;
  /** Side the menu opens on (into the call). */
  popoverSide?: CallToolbarPopoverSide;
  /** In the Document PiP window: the menu is fixed to the window. */
  pip?: boolean;
  iconStrokeWidth?: number;
  /** Controlled open state — parent coordinates with capture/audio menus. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  menuContentRef?: RefObject<HTMLDivElement | null>;
  /**
   * No trigger of its own: opened from elsewhere (More's "Reactions" item when the react button
   * overflowed); the menu is placed against the nearest positioned ancestor (the More button).
   */
  hideTrigger?: boolean;
};

const MOODS: readonly CallMood[] = ['energized', 'discouraged', 'tension'];

/**
 * Explicit px throughout: the spacing tokens are remapped. The mood and status
 * buttons are never narrower than their longest word (statuses: their label);
 * a row that doesn't fit wraps, so no locale truncates or splits a word.
 */
const menuButtonClass =
  'border-0 text-[#f4f4f5] transition-colors hover:bg-[#3f3f46] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-not-allowed disabled:opacity-50';
/** Last in `cn`: an active button keeps its look while it is disabled. */
const menuButtonPressedClass =
  'bg-[#3f3f46] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.7)] disabled:opacity-100';
const menuDividerClass = 'h-px shrink-0 bg-[rgba(63,63,70,0.6)]';
const statusButtonClass = cn(
  menuButtonClass,
  'flex min-w-[min-content] flex-1 items-center justify-center gap-[6px] whitespace-nowrap rounded-[8px] border border-solid border-[rgba(82,82,91,0.5)] px-[6px] py-[9px] text-[12px] leading-[16px] [@media(pointer:coarse)]:min-h-[44px]',
);

/** The in-call reactions menu. From the bottom up: statuses, moods, emoji. */
export function HumanChatPanelCallReactPopover({
  disabled = false,
  reactionsSendReady = true,
  localHandRaised,
  localAway = false,
  localMood = null,
  localEmojiCapped = false,
  onSendReaction,
  onSendMood,
  onToggleRaiseHand,
  onToggleAway,
  variant = 'inBanner',
  buttonPx = 36,
  popoverSide = 'top',
  pip = false,
  iconStrokeWidth,
  open: openProp,
  onOpenChange: onOpenChangeProp,
  triggerRef,
  menuContentRef,
  hideTrigger = false,
}: HumanChatPanelCallReactPopoverProps) {
  const t = useTranslations('HumanChatPanel');
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = openProp ?? uncontrolledOpen;
  const isFull = variant === 'floating';
  const isPip = pip;

  const setOpen = (next: boolean) => {
    onOpenChangeProp?.(next);
    if (openProp === undefined) {
      setUncontrolledOpen(next);
    }
  };
  const isTouchToolbar = useIsMobile() ?? false;
  const strokeWidth = iconStrokeWidth ?? (isFull ? 2 : 1.75);

  const handleSend = (emoji: string) => {
    onSendReaction(emoji);
    setOpen(false);
  };

  /** Yellow while our own Attention or Away is on: the menu behind it is where to end it. */
  const statusOn = localHandRaised || localAway;
  const reactTriggerActive = open || statusOn;
  /** Points where the menu opens. */
  const Chevron =
    popoverSide === 'bottom'
      ? ChevronDown
      : popoverSide === 'left'
      ? ChevronLeft
      : popoverSide === 'right'
      ? ChevronRight
      : ChevronUp;
  const emojiActionsDisabled = disabled || !reactionsSendReady;

  const triggerClassName = cn(
    'inline-flex shrink-0 items-center justify-center gap-0.5 rounded-full border shadow-sm transition-colors focus-visible:outline focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
    isFull
      ? cn(
          'box-border border-transparent p-0 text-white shadow-none hover:bg-white/12 focus-visible:ring-white/70 aria-expanded:bg-white/16',
          FLOATING_TRIGGER_SIZE[buttonPx],
        )
      : /** Same footprint in PiP as the embedded dock — no separate compact tier. */
        cn(
          'border-border/60 bg-background text-foreground hover:bg-muted',
          isTouchToolbar ? 'h-11 w-11 px-0' : 'h-8 w-8 px-0',
        ),
  );

  const menuPanelClass = cn(
    /**
     * The embedded (non-PiP) floating dock is a resizable widget with
     * `overflow-hidden`, much shorter than the viewport — `--hypha-call-dock-popover-max-h`
     * (set on the dock root from its actual measured height) additionally
     * caps this so a tall menu can't extend past the dock's own box and get
     * clipped with no way to scroll to the rest. Falls back to effectively
     * unset (9999px) wherever the dock doesn't set it (PiP, fullscreen).
     */
    'z-[140] box-border max-h-[min(70vh,calc(100dvh-8rem),var(--hypha-call-dock-popover-max-h,9999px))] overflow-y-auto overflow-x-hidden rounded-[12px] border border-solid border-[#3f3f46] bg-[#09090b] p-[8px] text-[#f4f4f5] shadow-xl',
    isPip
      ? cn(
          /**
           * A PiP window can be too short for the menu: a reversed column starts scrolled to the
           * statuses at the bottom, whenever the height cap arrives.
           */
          'flex flex-col-reverse',
          /**
           * `fixed` anchors to the PiP window's own viewport: centering on the
           * trigger would not clamp to the window, because the trigger sits
           * toward one side of the toolbar.
           */
          callToolbarPopoverPositionClass({ side: popoverSide, pip: true }),
        )
      : /** Default (sidebar, bottom bar): `absolute bottom-full`, above the trigger. */
        callToolbarPopoverPositionClass({ side: popoverSide, align: 'end' }),
    /**
     * A concrete width, not shrink-to-fit: the mood and status rows are
     * `flex-1` children, which add nothing to a max-content width. Wider on
     * touch, where the emoji cells are 44 px.
     */
    'w-[min(calc(100dvw-1rem),248px)] [@media(pointer:coarse)]:w-[min(calc(100dvw-1rem),264px)]',
  );

  return (
    <div
      className={hideTrigger ? 'contents' : 'relative'}
      data-call-interactive
    >
      {hideTrigger ? null : (
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          data-testid="call-react-trigger"
          data-call-interactive
          className={triggerClassName}
          title={t('callReactButton')}
          aria-label={t('callReactButtonAria')}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Heart
            className={cn(
              isFull ? FLOATING_HEART_SIZE[buttonPx] : 'h-4 w-4',
              isFull
                ? /** Bar glyph: yellow and filled while a status is on, white otherwise. */
                  statusOn
                  ? 'fill-yellow-300/40 stroke-yellow-300 text-yellow-300'
                  : 'fill-none stroke-white text-white'
                : reactTriggerActive
                ? callAccentToolbarHeartActive
                : 'fill-none',
            )}
            strokeWidth={strokeWidth}
            aria-hidden
          />
          {isFull ? null : (
            <Chevron
              className={cn(
                'h-3.5 w-3.5 shrink-0 opacity-70 transition-transform duration-200',
                open && 'rotate-180',
              )}
              strokeWidth={strokeWidth}
              aria-hidden
            />
          )}
        </button>
      )}
      {open ? (
        <div
          ref={menuContentRef}
          role="menu"
          aria-label={t('callReactButton')}
          data-testid="call-react-popover-content"
          data-call-interactive
          className={menuPanelClass}
        >
          <div className="flex shrink-0 flex-col gap-[8px]">
            <div className="grid grid-cols-[repeat(5,32px)] justify-center gap-[6px] [@media(pointer:coarse)]:grid-cols-[repeat(5,44px)] [@media(pointer:coarse)]:gap-[4px]">
              {CALL_REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  role="menuitem"
                  disabled={emojiActionsDisabled || localEmojiCapped}
                  aria-label={t('callReactSendEmoji', { emoji })}
                  className={cn(
                    menuButtonClass,
                    'inline-flex h-[32px] w-[32px] items-center justify-center rounded-[6px] bg-[rgba(39,39,42,0.9)] p-0 text-[16px] leading-none [@media(pointer:coarse)]:h-[44px] [@media(pointer:coarse)]:w-[44px]',
                  )}
                  onClick={() => handleSend(emoji)}
                >
                  {emoji}
                </button>
              ))}
            </div>

            <div className={menuDividerClass} />

            <div className="flex flex-wrap gap-[6px]">
              {MOODS.map((mood) => (
                <button
                  key={mood}
                  type="button"
                  role="menuitemcheckbox"
                  data-testid={`call-mood-button-${mood}`}
                  disabled={emojiActionsDisabled || localMood !== null}
                  aria-checked={localMood === mood}
                  className={cn(
                    menuButtonClass,
                    'flex min-w-[min-content] flex-1 basis-0 flex-col items-center gap-[5px] rounded-[8px] border border-solid border-[rgba(82,82,91,0.5)] px-[2px] pb-[7px] pt-[9px] text-[11px] font-medium leading-[13px]',
                    localMood === mood && menuButtonPressedClass,
                  )}
                  onClick={() => {
                    onSendMood?.(mood);
                    setOpen(false);
                  }}
                >
                  <CallStateIcon kind={mood} sizePx={24} />
                  <span className="text-center">{t(MOOD_LABEL_KEY[mood])}</span>
                </button>
              ))}
            </div>

            <div className={menuDividerClass} />

            <div className="flex flex-wrap gap-[6px]">
              <button
                type="button"
                disabled={disabled}
                data-testid="call-raise-hand-button"
                role="menuitemcheckbox"
                aria-checked={localHandRaised}
                className={cn(
                  statusButtonClass,
                  localHandRaised && menuButtonPressedClass,
                )}
                onClick={() => {
                  onToggleRaiseHand();
                  setOpen(false);
                }}
              >
                <CallStateIcon
                  kind="attention"
                  sizePx={18}
                  className="shrink-0"
                />
                <span>
                  {localHandRaised ? t('callLowerHand') : t('callRaiseHand')}
                </span>
              </button>
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={localAway}
                /** Coming back always works; going Away needs the call. */
                disabled={localAway ? disabled : emojiActionsDisabled}
                data-testid="call-away-button"
                className={cn(
                  statusButtonClass,
                  localAway && menuButtonPressedClass,
                )}
                onClick={() => {
                  onToggleAway?.();
                  setOpen(false);
                }}
              >
                <CallStateIcon kind="away" sizePx={18} className="shrink-0" />
                <span>
                  {localAway ? t('callReactImBack') : t('callReactAway')}
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
