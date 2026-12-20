'use client';

import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  X,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { forwardRef, useId, type KeyboardEvent } from 'react';
import { cn } from '@hypha-platform/ui-utils';
import type { CallNotice, CallNoticeSeverity } from './call-notice-queue';
import { CallAttentionIcon } from './call-attention-icon';
import { CallRecordingDot } from './call-recording-dot';

/** Where the card is shown: the large views, a phone, or the small PiP window. */
export type CallNoticeDensity = 'default' | 'large' | 'phone' | 'pip';

/**
 * The chrome's glass (`CALL_SURFACE_GLASS_CLASS` in `call-surface.tsx`) with a denser fill, so the
 * text keeps its contrast over any picture: white on black/70 over a pure white video is 8.5:1,
 * the softer white/80 line 6:1.
 */
export const CALL_NOTICE_GLASS_CLASS =
  'border border-white/12 bg-black/70 text-white shadow-[0_8px_28px_-12px_rgba(0,0,0,0.6)] backdrop-blur-md backdrop-saturate-150';

/** Same palette as the own-status indicator (#2863). Icons stay above 3:1 on the glass. */
const SEVERITY_TEXT_CLASS: Record<CallNoticeSeverity, string> = {
  info: 'text-zinc-200',
  success: 'text-emerald-400',
  warning: 'text-amber-300',
  error: 'text-rose-400',
  recording: 'text-red-400',
  attention: 'text-amber-300',
};

/** Explicit px: the spacing tokens are remapped in the call (`--spacing-8` is 48 px). */
const SIZES: Record<
  CallNoticeDensity,
  {
    pad: string;
    title: string;
    detail: string;
    iconPx: number;
    button: string;
    closePx: number;
    hit: string;
    /** Inline, in px: the side padding must not depend on generated utility classes. */
    padStartPx: number;
    buttonPadPx: number;
  }
> = {
  default: {
    pad: 'gap-[8px] py-[8px] pe-[6px]',
    title: 'text-[13px]',
    detail: 'text-[12px]',
    iconPx: 16,
    button: 'h-[28px] text-[12px]',
    closePx: 28,
    hit: '',
    padStartPx: 16,
    buttonPadPx: 16,
  },
  large: {
    pad: 'gap-[8px] py-[8px] pe-[6px]',
    title: 'text-[14px]',
    detail: 'text-[12px]',
    iconPx: 16,
    button: 'h-[28px] text-[12px]',
    closePx: 28,
    hit: '',
    padStartPx: 16,
    buttonPadPx: 16,
  },
  phone: {
    pad: 'gap-[8px] py-[8px] pe-[6px]',
    title: 'text-[14px]',
    detail: 'text-[13px]',
    iconPx: 18,
    button: 'h-[32px] text-[13px]',
    closePx: 32,
    /** 32 px drawn, 44 px to the finger. */
    hit: 'relative before:absolute before:-inset-[6px] before:content-[""]',
    padStartPx: 16,
    buttonPadPx: 18,
  },
  pip: {
    pad: 'gap-[6px] py-[4px] pe-[4px]',
    title: 'text-[12px]',
    detail: 'text-[11px]',
    iconPx: 13,
    button: 'h-[24px] text-[11px]',
    closePx: 24,
    hit: '',
    padStartPx: 12,
    buttonPadPx: 12,
  },
};

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70';

function SeverityIcon({
  notice,
  sizePx,
}: {
  notice: CallNotice;
  sizePx: number;
}) {
  const colour = SEVERITY_TEXT_CLASS[notice.severity];
  if (notice.busy) {
    return (
      <Loader2
        aria-hidden
        data-call-notice-icon="busy"
        className={cn('shrink-0 motion-safe:animate-spin', colour)}
        width={sizePx}
        height={sizePx}
      />
    );
  }
  if (notice.severity === 'recording') {
    return <CallRecordingDot sizePx={sizePx} />;
  }
  if (notice.severity === 'attention') {
    return <CallAttentionIcon sizePx={sizePx} />;
  }
  const Icon =
    notice.severity === 'success'
      ? CheckCircle2
      : notice.severity === 'error'
      ? AlertCircle
      : notice.severity === 'warning'
      ? AlertTriangle
      : Info;
  return (
    <Icon
      aria-hidden
      data-call-notice-icon={notice.severity}
      className={cn('shrink-0', colour)}
      width={sizePx}
      height={sizePx}
    />
  );
}

/**
 * #2862 D9: one notice. Dark glass like the chrome, 10 px radius, the severity icon, a bold line and at most one softer line, an action button named for what it
 * does, "+N waiting", and an X on every notice (D1a). Esc closes it while it has the focus.
 * Severity never rests on colour alone: icon and wording carry it too.
 */
export const CallNoticeCard = forwardRef<
  HTMLButtonElement,
  {
    notice: CallNotice;
    density?: CallNoticeDensity;
    waitingCount?: number;
    onDismiss: () => void;
    onShowNext?: () => void;
  }
>(function CallNoticeCard(
  { notice, density = 'default', waitingCount = 0, onDismiss, onShowNext },
  actionRef,
) {
  const t = useTranslations('HumanChatPanel');
  const titleId = useId();
  const size = SIZES[density];
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    onDismiss();
  };
  return (
    <div
      role="group"
      aria-labelledby={titleId}
      data-call-notice={notice.severity}
      data-call-notice-id={notice.id}
      onKeyDown={onKeyDown}
      className={cn(
        'pointer-events-auto relative flex w-full items-center overflow-hidden rounded-[10px]',
        CALL_NOTICE_GLASS_CLASS,
        size.pad,
      )}
      style={{ paddingInlineStart: size.padStartPx }}
    >
      {/** Keyed by state: a new state of the same notice crossfades in place (no motion if reduced). */}
      <div
        key={`${notice.severity}|${notice.title}|${notice.detail ?? ''}`}
        className="flex min-w-0 flex-1 items-center gap-[8px] motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200"
      >
        <span className="flex shrink-0 items-center">
          <SeverityIcon notice={notice} sizePx={size.iconPx} />
        </span>
        <div className="min-w-0 flex-1">
          {/** The size goes first: tailwind-merge drops a `leading-*` that precedes a font size. */}
          <p
            id={titleId}
            className={cn(size.title, 'font-semibold leading-snug text-white')}
          >
            {notice.title}
          </p>
          {notice.detail ? (
            <p className={cn(size.detail, 'leading-snug text-white/80')}>
              {notice.detailParts
                ? notice.detailParts.map((part, index) => (
                    <span
                      key={index}
                      className={part.dim ? 'text-white/50' : undefined}
                    >
                      {part.text}
                    </span>
                  ))
                : notice.detail}
            </p>
          ) : null}
        </div>
      </div>
      {notice.action ? (
        <button
          ref={actionRef}
          type="button"
          data-call-notice-action=""
          onClick={notice.action.busy ? undefined : notice.action.onAction}
          disabled={notice.action.busy}
          aria-busy={notice.action.busy || undefined}
          className={cn(
            'inline-flex shrink-0 items-center gap-[6px] rounded-full border border-white/20 bg-white/12 font-medium text-white hover:bg-white/20 disabled:cursor-default disabled:opacity-80',
            FOCUS_RING,
            size.button,
            size.hit,
          )}
          style={{
            paddingInline: size.buttonPadPx,
          }}
        >
          {notice.action.busy ? (
            <Loader2
              aria-hidden
              className="shrink-0 motion-safe:animate-spin"
              width={12}
              height={12}
            />
          ) : null}
          {notice.action.label}
        </button>
      ) : null}
      {waitingCount > 0 && onShowNext ? (
        <button
          type="button"
          data-call-notice-next=""
          onClick={onShowNext}
          aria-label={t('callNoticeShowNext', { count: waitingCount })}
          className={cn(
            'shrink-0 rounded-full px-[8px] font-medium text-white/85 hover:bg-white/12',
            FOCUS_RING,
            density === 'pip' ? 'h-[24px] text-[11px]' : 'h-[28px] text-[12px]',
            density === 'phone' && 'h-[32px]',
            size.hit,
          )}
        >
          {t('callNoticeWaiting', { count: waitingCount })}
        </button>
      ) : null}
      <button
        type="button"
        data-call-notice-dismiss=""
        onClick={onDismiss}
        aria-label={t('callNoticeDismiss')}
        className={cn(
          'flex shrink-0 items-center justify-center rounded-full text-white/80 hover:bg-white/12 hover:text-white',
          FOCUS_RING,
          size.hit,
        )}
        style={{ width: size.closePx, height: size.closePx }}
      >
        <X aria-hidden width={14} height={14} />
      </button>
    </div>
  );
});
