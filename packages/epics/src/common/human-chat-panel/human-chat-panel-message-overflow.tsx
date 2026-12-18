'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslations } from 'next-intl';
import type { PointerEvent, ReactNode } from 'react';
import {
  Copy,
  Link2,
  MoreHorizontal,
  Pencil,
  Reply,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  useIsMobile,
  usePrefersCoarsePointer,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import {
  stripMatrixReplyFallback,
  replacePlainTextMatrixMxidsWithLabels,
} from '@hypha-platform/core/client';
import { usePathname } from 'next/navigation';
import { useOptionalChatPanelInputs } from '../chat-panel-inputs';

import { MobileBottomMenu } from '../mobile-bottom-menu';
import { requestAttachChatGif } from './chat-gif-attach';
import { HumanChatPanelEmojiGifPanel } from './human-chat-panel-emoji-gif-panel';
import type { ChatPanelAttachmentMedia } from './chat-panel-media-types';
import { buildHyphaChatMessageUrl } from './human-chat-message-link';
import { useHumanChatPanel } from '../human-chat-panel-context';
import { openSignalThreadSlug } from '../signal-page-slug';
import {
  MESSAGE_LONG_PRESS_MS,
  messageLongPressCancelledByMove,
  messageLongPressIgnoresTarget,
} from './message-long-press';
import { touchComposerFromViewportFlags } from './touch-composer-flags';

const TouchMenuDismissContext = createContext<(() => void) | null>(null);

type MessageMenuItemProps = {
  disabled?: boolean;
  className?: string;
  onSelect?: (event: { preventDefault: () => void }) => void;
  children?: ReactNode;
};

function BottomSheetMenuItem({
  disabled,
  className,
  onSelect,
  children,
}: MessageMenuItemProps) {
  const dismiss = useContext(TouchMenuDismissContext);
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      className={cn(
        'flex min-h-11 w-full items-center gap-2 rounded-none px-3 text-left text-2 font-normal leading-5 text-foreground',
        'transition-colors hover:bg-muted/80 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        'disabled:pointer-events-none disabled:opacity-50',
        '[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:stroke-[1.25] [&_svg]:text-muted-foreground',
        className,
      )}
      onClick={() => {
        if (disabled) return;
        let prevented = false;
        onSelect?.({
          preventDefault() {
            prevented = true;
          },
        });
        if (!prevented) dismiss?.();
      }}
    >
      {children}
    </button>
  );
}

function BottomSheetMenuSeparator() {
  return <div role="separator" className="my-1 h-px bg-neutral-6" />;
}

const RECENT_REACTIONS_STORAGE_KEY = 'hypha-chat-recent-reactions';
const RECENT_REACTIONS_BUMP_EVENT = 'hypha-chat-recent-reactions-bump';
const QUICK_REACTIONS_COUNT = 6;
const DEFAULT_QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '🙏', '✅'] as const;

type UIMessagePart =
  | { type: 'text'; text: string }
  | { type: string; [k: string]: unknown };

function readRecentReactions(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_REACTIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is string => typeof x === 'string' && x.length > 0,
    );
  } catch {
    return [];
  }
}

export function pushRecentChatReaction(emoji: string) {
  try {
    const prev = readRecentReactions().filter((e) => e !== emoji);
    const next = [emoji, ...prev].slice(0, 32);
    localStorage.setItem(RECENT_REACTIONS_STORAGE_KEY, JSON.stringify(next));
    globalThis.dispatchEvent?.(new Event(RECENT_REACTIONS_BUMP_EVENT));
  } catch {
    // ignore
  }
}

/** Plain message body for copy / TTS only (no attachment filename fallback). */
function getMessagePlainTextBody(m: { parts?: UIMessagePart[] }): string {
  const textParts =
    m.parts?.filter(
      (p): p is { type: 'text'; text: string } => p.type === 'text',
    ) ?? [];
  return stripMatrixReplyFallback(textParts.map((p) => p.text).join(''));
}

export type HumanChatPanelMessageOverflowProps = {
  roomId: string | null;
  messageId: string;
  /** True for welcome / system rows — no menu. */
  disabled?: boolean;
  canReact?: boolean;
  onReact?: (emoji: string) => void | Promise<void>;
  onEdit?: () => void;
  onReply?: () => void;
  /** Match hover bar: disable Edit in overflow when false even if `onEdit` is set. */
  menuCanEdit?: boolean;
  /** Match hover bar: disable Reply in overflow when false even if `onReply` is set. */
  menuCanReply?: boolean;
  onDeleteMessage?: (messageId: string) => void | Promise<void>;
  /** Current Matrix user id; used for delete permission. */
  currentUserId?: string | null;
  /** Touch: long-press opens a sheet that slides up from the bottom of the screen. */
  isTouchComposer?: boolean;
  /** Message author MXID when known (for delete permission). */
  senderMatrixId?: string;
  /** Resolve `@mxid` tokens to human labels for read-aloud. */
  resolveMatrixMemberLabel?: (matrixUserId: string) => string;
  message: {
    parts?: UIMessagePart[];
    media?: ChatPanelAttachmentMedia;
    mediaSlots?: ChatPanelAttachmentMedia[];
  };
  /**
   * Row content; pass a function to receive the ⋯ dropdown trigger node
   * (place it inside the floating action bar).
   */
  children: ReactNode | ((moreMenuTrigger: ReactNode) => ReactNode);
};

function useQuickReactions(): string[] {
  const [recent, setRecent] = useState<string[]>([]);

  useEffect(() => {
    const refresh = () => setRecent(readRecentReactions());
    refresh();
    const onStorage = (e: StorageEvent) => {
      if (e.key === RECENT_REACTIONS_STORAGE_KEY) {
        refresh();
      }
    };
    globalThis.addEventListener?.('storage', onStorage);
    globalThis.addEventListener?.(RECENT_REACTIONS_BUMP_EVENT, refresh);
    return () => {
      globalThis.removeEventListener?.('storage', onStorage);
      globalThis.removeEventListener?.(RECENT_REACTIONS_BUMP_EVENT, refresh);
    };
  }, []);

  return useMemo(() => {
    const out: string[] = [];
    for (const e of recent) {
      if (out.length >= QUICK_REACTIONS_COUNT) break;
      if (!out.includes(e)) out.push(e);
    }
    for (const e of DEFAULT_QUICK_REACTIONS) {
      if (out.length >= QUICK_REACTIONS_COUNT) break;
      if (!out.includes(e)) out.push(e);
    }
    return out.slice(0, QUICK_REACTIONS_COUNT);
  }, [recent]);
}

function useMessageLongPress(onLongPress: () => void, enabled: boolean) {
  const timerRef = useRef<number | null>(null);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const heldRef = useRef(false);
  const onLongPressRef = useRef(onLongPress);
  onLongPressRef.current = onLongPress;

  const reset = useCallback(() => {
    if (timerRef.current != null) window.clearTimeout(timerRef.current);
    timerRef.current = null;
    originRef.current = null;
    heldRef.current = false;
  }, []);

  useEffect(() => reset, [reset]);

  const onPointerDown = useCallback(
    (event: PointerEvent) => {
      if (!enabled) return;
      if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
      if (messageLongPressIgnoresTarget(event.target)) return;
      if (timerRef.current != null) window.clearTimeout(timerRef.current);
      heldRef.current = false;
      originRef.current = { x: event.clientX, y: event.clientY };
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        heldRef.current = true;
        window.getSelection()?.removeAllRanges();
      }, MESSAGE_LONG_PRESS_MS);
    },
    [enabled],
  );

  const onPointerMove = useCallback(
    (event: PointerEvent) => {
      const origin = originRef.current;
      if (!origin && !heldRef.current) return;
      const dx = origin ? event.clientX - origin.x : 0;
      const dy = origin ? event.clientY - origin.y : 0;
      if (origin && messageLongPressCancelledByMove(dx, dy)) reset();
    },
    [reset],
  );

  const onPointerUp = useCallback(() => {
    const held = heldRef.current;
    reset();
    if (held) onLongPressRef.current();
  }, [reset]);

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: reset,
  };
}

function MenuSections({
  t,
  quickEmojis,
  canReact,
  onReact,
  onEdit,
  onReply,
  canEdit,
  canReply,
  canCopy,
  onCopyText,
  onCopyLink,
  copyMessageLinkTarget,
  onSpeak,
  canDelete,
  onRequestDelete,
  onAfterAddReaction,
  onAfterQuickReaction,
  onOpenFullReactionPicker,
  sheetLayout = false,
  Sub,
  SubTrigger,
  SubContent,
  Item,
  Separator,
}: {
  t: (key: string, values?: Record<string, string | number>) => string;
  quickEmojis: string[];
  canReact: boolean;
  onReact?: (emoji: string) => void | Promise<void>;
  onEdit?: () => void;
  onReply?: () => void;
  canEdit: boolean;
  canReply: boolean;
  canCopy: boolean;
  onCopyText: () => void;
  onCopyLink: () => void;
  copyMessageLinkTarget: string;
  onSpeak: () => void;
  canDelete: boolean;
  onRequestDelete: () => void;
  /** e.g. close ⋯ dropdown after picking from full picker */
  onAfterAddReaction?: () => void;
  /** Close menu after tapping a quick emoji (top row). */
  onAfterQuickReaction?: () => void;
  /** Touch: open the emoji grid inside this menu instead of a hover submenu. */
  onOpenFullReactionPicker?: () => void;
  /** Full-width rows for the phone sheet. */
  sheetLayout?: boolean;
  Sub?: typeof ContextMenuSub | typeof DropdownMenuSub;
  SubTrigger?: typeof ContextMenuSubTrigger | typeof DropdownMenuSubTrigger;
  SubContent?: typeof ContextMenuSubContent | typeof DropdownMenuSubContent;
  Item: (props: MessageMenuItemProps) => ReactNode;
  Separator: (props: { className?: string }) => ReactNode;
}) {
  const handleQuickReact = (emoji: string) => {
    if (!onReact) return;
    pushRecentChatReaction(emoji);
    void onReact(emoji);
    onAfterQuickReaction?.();
  };

  return (
    <>
      <div
        className={cn(
          'flex gap-1 px-1 pb-1 pt-0.5',
          sheetLayout && 'gap-1.5 px-2 pt-1',
        )}
      >
        {quickEmojis.map((emoji) => (
          <button
            key={emoji}
            type="button"
            disabled={!canReact || !onReact}
            className={cn(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/40 text-base transition-colors hover:bg-muted',
              sheetLayout && 'h-9 w-auto flex-1 rounded-md text-base',
              (!canReact || !onReact) && 'pointer-events-none opacity-40',
            )}
            aria-label={t('contextReactWith', { emoji })}
            onClick={() => handleQuickReact(emoji)}
          >
            {emoji}
          </button>
        ))}
      </div>
      {onOpenFullReactionPicker ? (
        <Item
          disabled={!canReact || !onReact}
          onSelect={(event) => {
            event.preventDefault();
            if (canReact && onReact) onOpenFullReactionPicker();
          }}
        >
          <span className="flex-1">{t('addReactionButton')}</span>
        </Item>
      ) : Sub && SubTrigger && SubContent ? (
        <Sub>
          <SubTrigger
            disabled={!canReact || !onReact}
            className="flex cursor-pointer items-center gap-2 pr-1"
          >
            <span className="flex-1">{t('addReactionButton')}</span>
          </SubTrigger>
          <SubContent
            sideOffset={2}
            collisionPadding={12}
            className="z-[110] w-[min(calc(100vw-2rem),22rem)] max-w-[min(22rem,calc(100vw-1rem))] overflow-hidden border-border p-0 shadow-lg"
            onWheel={(event) => event.stopPropagation()}
            onEscapeKeyDown={(event) => {
              event.stopPropagation();
            }}
          >
            <HumanChatPanelEmojiGifPanel
              ariaLabel={t('addReactionButton')}
              onEmojiSelect={(native) => {
                pushRecentChatReaction(native);
                if (onReact) void onReact(native);
                onAfterAddReaction?.();
              }}
              onGifFile={(file) => {
                requestAttachChatGif(file);
                onAfterAddReaction?.();
              }}
            />
          </SubContent>
        </Sub>
      ) : null}
      <Separator />
      <Item
        disabled={!canEdit}
        onSelect={() => {
          if (canEdit) onEdit?.();
        }}
      >
        <span className="flex-1">{t('contextEditMessage')}</span>
        <Pencil className="size-4 shrink-0 opacity-70" aria-hidden />
      </Item>
      <Item
        disabled={!canReply}
        onSelect={() => {
          if (canReply) onReply?.();
        }}
      >
        <span className="flex-1">{t('contextReply')}</span>
        <Reply className="size-4 shrink-0 opacity-70" aria-hidden />
      </Item>
      <Separator />
      <Item
        disabled={!canCopy}
        onSelect={() => {
          if (canCopy) void onCopyText();
        }}
      >
        <span className="flex-1">{t('contextCopyText')}</span>
        <Copy className="size-4 shrink-0 opacity-70" aria-hidden />
      </Item>
      <Item
        disabled={!copyMessageLinkTarget}
        onSelect={() => {
          if (copyMessageLinkTarget) void onCopyLink();
        }}
      >
        <span className="flex-1">{t('contextCopyMessageLink')}</span>
        <Link2 className="size-4 shrink-0 opacity-70" aria-hidden />
      </Item>
      <Item
        disabled={!canCopy}
        onSelect={() => {
          if (canCopy) onSpeak();
        }}
      >
        <span className="flex-1">{t('contextSpeakMessage')}</span>
        <Volume2 className="size-4 shrink-0 opacity-70" aria-hidden />
      </Item>
      <Separator />
      <Item
        disabled={!canDelete}
        className="text-destructive focus:bg-destructive/10 focus:text-destructive data-[highlighted]:bg-destructive/10 data-[highlighted]:text-destructive"
        onSelect={() => {
          if (canDelete) onRequestDelete();
        }}
      >
        <span className="flex-1">{t('contextDeleteMessage')}</span>
        <Trash2 className="size-4 shrink-0 opacity-80" aria-hidden />
      </Item>
    </>
  );
}

export function HumanChatPanelMessageOverflow({
  roomId,
  messageId,
  disabled = false,
  canReact = false,
  onReact,
  onEdit,
  onReply,
  menuCanEdit,
  menuCanReply,
  onDeleteMessage,
  currentUserId,
  senderMatrixId,
  isTouchComposer,
  resolveMatrixMemberLabel,
  message,
  children,
}: HumanChatPanelMessageOverflowProps) {
  const t = useTranslations('HumanChatPanel');
  const tCommon = useTranslations('Common');
  const pathname = usePathname() ?? '';
  const panelInputs = useOptionalChatPanelInputs();
  const quickEmojis = useQuickReactions();
  const isMobile = useIsMobile();
  const prefersCoarsePointer = usePrefersCoarsePointer();
  const inferredTouch = touchComposerFromViewportFlags(
    isMobile,
    prefersCoarsePointer,
  );
  const touchComposer = isTouchComposer ?? inferredTouch;
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [reactionPickerOpen, setReactionPickerOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const plain = useMemo(() => getMessagePlainTextBody(message), [message]);
  const speakablePlain = useMemo(() => {
    if (!plain.trim()) return '';
    if (!resolveMatrixMemberLabel) return plain;
    return replacePlainTextMatrixMxidsWithLabels(
      plain,
      resolveMatrixMemberLabel,
    );
  }, [plain, resolveMatrixMemberLabel]);
  const canCopy = plain.trim().length > 0;
  const canEdit = menuCanEdit ?? Boolean(onEdit);
  const canReply = menuCanReply ?? Boolean(onReply);
  const canDelete =
    Boolean(onDeleteMessage) &&
    Boolean(roomId) &&
    Boolean(currentUserId) &&
    Boolean(senderMatrixId) &&
    senderMatrixId === currentUserId &&
    !messageId.startsWith('hypha-send-pending') &&
    messageId !== 'welcome';

  const panel = useHumanChatPanel();
  // A message in a signal's thread links to the signal's own page.
  const threadSignalSlug =
    panel.coherenceRoomId?.trim() === roomId
      ? openSignalThreadSlug({
          inCoherenceMode: panel.mode === 'coherence',
          slug: panel.coherenceSlug,
          channel: panel.coherenceChannel,
          itemHref: panel.coherenceItemHref,
        })
      : null;

  const copyMessageLinkTarget = useMemo(() => {
    if (!roomId || !messageId || messageId === 'welcome') return '';
    // Inside the chat panel the page around it builds the link; elsewhere
    // (the Context tab discussion) it comes from the address.
    if (panelInputs) {
      return (
        panelInputs.routes.messageLink({
          roomId,
          messageId,
          signalSlug: threadSignalSlug,
        }) ?? ''
      );
    }
    return (
      buildHyphaChatMessageUrl(pathname, roomId, messageId, threadSignalSlug) ??
      ''
    );
  }, [panelInputs, pathname, roomId, messageId, threadSignalSlug]);

  const onCopyText = useCallback(async () => {
    if (!canCopy) return;
    try {
      await navigator.clipboard.writeText(plain);
    } catch {
      // ignore
    }
  }, [canCopy, plain]);

  const onCopyLink = useCallback(async () => {
    if (!copyMessageLinkTarget) return;
    try {
      await navigator.clipboard.writeText(copyMessageLinkTarget);
    } catch {
      // ignore
    }
  }, [copyMessageLinkTarget]);

  const onSpeak = useCallback(() => {
    if (
      !speakablePlain.trim() ||
      typeof globalThis.speechSynthesis === 'undefined'
    ) {
      return;
    }
    globalThis.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(speakablePlain);
    u.lang = document.documentElement.lang || 'en';
    globalThis.speechSynthesis.speak(u);
  }, [speakablePlain]);

  const confirmDelete = useCallback(async () => {
    if (!canDelete || !onDeleteMessage || deleteBusy) return;
    setDeleteError(null);
    setDeleteBusy(true);
    try {
      await onDeleteMessage(messageId);
      setDeleteOpen(false);
      setDropdownOpen(false);
    } catch {
      setDeleteError(t('messageDeleteFailed'));
    } finally {
      setDeleteBusy(false);
    }
  }, [canDelete, deleteBusy, messageId, onDeleteMessage, t]);

  const openedAtRef = useRef(0);
  const openTouchMenu = useCallback(() => {
    openedAtRef.current = Date.now();
    window.getSelection()?.removeAllRanges();
    setDropdownOpen(true);
  }, []);
  const dismissTouchMenu = useCallback(() => {
    setDropdownOpen(false);
    setReactionPickerOpen(false);
  }, []);
  const longPress = useMessageLongPress(
    openTouchMenu,
    touchComposer && !disabled,
  );

  if (disabled) {
    return typeof children === 'function' ? (
      <>{children(null)}</>
    ) : (
      <>{children}</>
    );
  }

  const menuPropsBase = {
    t,
    quickEmojis,
    canReact,
    onReact,
    onEdit,
    onReply,
    canEdit,
    canReply,
    canCopy,
    onCopyText,
    onCopyLink,
    copyMessageLinkTarget,
    onSpeak,
    canDelete,
    onRequestDelete: () => setDeleteOpen(true),
  } as const;

  const contextMenu = (
    <MenuSections
      {...menuPropsBase}
      onAfterAddReaction={undefined}
      onAfterQuickReaction={() => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Escape',
            code: 'Escape',
            bubbles: true,
          }),
        );
      }}
      Sub={ContextMenuSub}
      SubTrigger={ContextMenuSubTrigger}
      SubContent={ContextMenuSubContent}
      Item={ContextMenuItem}
      Separator={ContextMenuSeparator}
    />
  );

  const actionMenu = touchComposer ? (
    reactionPickerOpen ? (
      <HumanChatPanelEmojiGifPanel
        ariaLabel={t('addReactionButton')}
        onEmojiSelect={(native) => {
          pushRecentChatReaction(native);
          if (onReact) void onReact(native);
          dismissTouchMenu();
        }}
        onGifFile={(file) => {
          requestAttachChatGif(file);
          dismissTouchMenu();
        }}
      />
    ) : (
      <TouchMenuDismissContext.Provider value={dismissTouchMenu}>
        <MenuSections
          {...menuPropsBase}
          sheetLayout
          onAfterAddReaction={dismissTouchMenu}
          onAfterQuickReaction={dismissTouchMenu}
          onOpenFullReactionPicker={() => setReactionPickerOpen(true)}
          Item={BottomSheetMenuItem}
          Separator={BottomSheetMenuSeparator}
        />
      </TouchMenuDismissContext.Provider>
    )
  ) : (
    <MenuSections
      {...menuPropsBase}
      onAfterAddReaction={() => setDropdownOpen(false)}
      onAfterQuickReaction={() => setDropdownOpen(false)}
      Sub={DropdownMenuSub}
      SubTrigger={DropdownMenuSubTrigger}
      SubContent={DropdownMenuSubContent}
      Item={DropdownMenuItem}
      Separator={DropdownMenuSeparator}
    />
  );

  const moreSlot = (
    <DropdownMenu
      open={dropdownOpen}
      onOpenChange={(open) => {
        setDropdownOpen(open);
        if (!open) setReactionPickerOpen(false);
      }}
      modal={false}
    >
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-sm p-0 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground [&_svg]:block"
          aria-label={t('moreButton')}
          aria-expanded={dropdownOpen}
        >
          <MoreHorizontal className="h-3 w-3" strokeWidth={2} aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        side="bottom"
        sideOffset={4}
        collisionPadding={16}
        className="min-w-[220px] p-1"
      >
        {touchComposer ? null : actionMenu}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const rowInner =
    typeof children === 'function'
      ? children(touchComposer ? null : moreSlot)
      : children;

  const keepMenuPastOpeningPress = (event: { preventDefault: () => void }) => {
    if (Date.now() - openedAtRef.current < 400) event.preventDefault();
  };
  const restoreFocusOnCloseRef = useRef(false);

  return (
    <>
      {touchComposer ? (
        <div
          className={cn(
            'relative touch-pan-y select-none [-webkit-touch-callout:none] [-webkit-user-select:none]',
            dropdownOpen && 'bg-foreground/[0.06]',
          )}
          onPointerDown={longPress.onPointerDown}
          onPointerMove={longPress.onPointerMove}
          onPointerUp={longPress.onPointerUp}
          onPointerCancel={longPress.onPointerCancel}
          onContextMenu={(event) => {
            if (messageLongPressIgnoresTarget(event.target)) return;
            event.preventDefault();
          }}
        >
          <button
            type="button"
            aria-label={t('moreButton')}
            aria-expanded={dropdownOpen}
            aria-haspopup="dialog"
            className="pointer-events-none absolute right-2 top-1 z-10 flex h-9 w-9 items-center justify-center rounded-none text-muted-foreground opacity-0 focus-visible:pointer-events-auto focus-visible:bg-popover focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-border"
            onClick={openTouchMenu}
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden />
          </button>
          {rowInner}
          <MobileBottomMenu
            open={dropdownOpen}
            onOpenChange={(open) => {
              setDropdownOpen(open);
              if (!open) setReactionPickerOpen(false);
            }}
            closeLabel={tCommon('close')}
            title={t('moreButton')}
            testId="chat-message-actions-sheet"
            onPointerDownOutside={keepMenuPastOpeningPress}
            onInteractOutside={keepMenuPastOpeningPress}
            onFocusOutside={keepMenuPastOpeningPress}
            onKeyDown={(event) => {
              if (
                event.key === 'Escape' ||
                event.key === 'Enter' ||
                event.key === ' '
              ) {
                restoreFocusOnCloseRef.current = true;
              }
            }}
            onCloseAutoFocus={(event) => {
              if (restoreFocusOnCloseRef.current) {
                restoreFocusOnCloseRef.current = false;
                return;
              }
              event.preventDefault();
            }}
          >
            <div className={cn(!reactionPickerOpen && 'pe-12')}>
              {actionMenu}
            </div>
          </MobileBottomMenu>
        </div>
      ) : (
        <ContextMenu>
          <ContextMenuTrigger asChild>{rowInner}</ContextMenuTrigger>
          <ContextMenuContent className="min-w-[220px] p-1">
            {contextMenu}
          </ContextMenuContent>
        </ContextMenu>
      )}

      <AlertDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          setDeleteOpen(open);
          if (!open) {
            setDeleteError(null);
            setDeleteBusy(false);
          }
        }}
      >
        <AlertDialogContent overlayClassName="bg-black/75 backdrop-blur-sm supports-[backdrop-filter]:bg-black/65">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('contextDeleteConfirmTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('contextDeleteConfirmDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError ? (
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
            </p>
          ) : null}
          <AlertDialogFooter className="gap-2 sm:space-x-0">
            <AlertDialogCancel disabled={deleteBusy} className="h-10">
              {t('contextDeleteCancel')}
            </AlertDialogCancel>
            <Button
              type="button"
              variant="default"
              colorVariant="error"
              className="h-10"
              disabled={deleteBusy}
              onClick={() => void confirmDelete()}
            >
              {deleteBusy ? t('loading') : t('contextDeleteConfirm')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
