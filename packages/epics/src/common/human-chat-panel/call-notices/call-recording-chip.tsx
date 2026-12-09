'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';
import { CALL_NOTICE_GLASS_CLASS } from './call-notice-card';
import { CallRecordingDot } from './call-recording-dot';

/**
 * #2862 D6/D18: the persistent recording mark after the recording card has shown once. Top centre
 * of the call window in every window, icon only: the record dot with a soft pulse, a pause icon
 * without it when paused. On desktop, near a limit, the caller passes the remaining time ("Ends in
 * 12 min") to show beside the dot. It stays on screen when the controls hide.
 *
 * With `onShowDetails` it is a button: a click shows the recording card again, for whoever missed
 * it and wonders what the dot means. Its hit area is at least 32 px (44 px on a phone), the glass
 * chip inside keeps its small look.
 */
export function CallRecordingChip({
  paused = false,
  density = 'default',
  timeLeft,
  onShowDetails,
  className,
}: {
  paused?: boolean;
  density?: 'default' | 'phone' | 'pip';
  /** Already worded and localised by the caller. */
  timeLeft?: string;
  onShowDetails?: () => void;
  className?: string;
}) {
  const t = useTranslations('HumanChatPanel');
  const name = paused ? t('callRecordingChipPaused') : t('callRecordingChip');
  const label = timeLeft ? `${name}. ${timeLeft}` : name;
  const heightPx = density === 'phone' ? 32 : density === 'pip' ? 24 : 28;
  const chip = (
    <span
      role={onShowDetails ? undefined : 'img'}
      aria-label={onShowDetails ? undefined : label}
      aria-hidden={onShowDetails ? true : undefined}
      data-call-recording-chip={paused ? 'paused' : 'recording'}
      className={cn(
        'pointer-events-none inline-flex items-center justify-center gap-[6px] rounded-full',
        CALL_NOTICE_GLASS_CLASS,
        timeLeft ? 'px-[10px]' : null,
        onShowDetails ? null : className,
      )}
      style={{ height: heightPx, minWidth: heightPx }}
    >
      <CallRecordingDot paused={paused} sizePx={density === 'pip' ? 12 : 14} />
      {timeLeft ? (
        <span aria-hidden className="text-[12px] font-medium text-white">
          {timeLeft}
        </span>
      ) : null}
    </span>
  );
  if (!onShowDetails) return chip;
  const targetPx = density === 'phone' ? 44 : 32;
  return (
    <button
      type="button"
      data-call-interactive=""
      aria-label={`${label}. ${t('callRecordingChipShowDetails')}`}
      title={t('callRecordingChipShowDetails')}
      onClick={onShowDetails}
      className={cn(
        'pointer-events-auto inline-flex items-center justify-center rounded-full outline-none',
        'focus-visible:ring-2 focus-visible:ring-white/80',
        '[&>[data-call-recording-chip]]:transition-colors hover:[&>[data-call-recording-chip]]:bg-black/70',
        className,
      )}
      style={{ minHeight: targetPx, minWidth: targetPx }}
    >
      {chip}
    </button>
  );
}
