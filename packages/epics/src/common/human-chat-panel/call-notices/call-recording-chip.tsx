'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';
import { CALL_NOTICE_GLASS_CLASS } from './call-notice-card';
import { CallRecordingDot } from './call-recording-dot';

/**
 * #2862 D6/D18 (shell, wired in the recording step): the persistent recording mark after the
 * recording card has shown once. Top centre of the call header in every window, icon only: the
 * record dot with a soft pulse, a pause icon without it when paused. On desktop, near a limit, the
 * caller passes the remaining time ("Ends in 12 min") to show beside the dot. It stays on screen
 * when the controls hide.
 */
export function CallRecordingChip({
  paused = false,
  density = 'default',
  timeLeft,
  className,
}: {
  paused?: boolean;
  density?: 'default' | 'phone' | 'pip';
  /** Already worded and localised by the caller. */
  timeLeft?: string;
  className?: string;
}) {
  const t = useTranslations('HumanChatPanel');
  const name = paused ? t('callRecordingChipPaused') : t('callRecordingChip');
  const heightPx = density === 'phone' ? 32 : density === 'pip' ? 24 : 28;
  return (
    <span
      role="img"
      aria-label={timeLeft ? `${name}. ${timeLeft}` : name}
      data-call-recording-chip={paused ? 'paused' : 'recording'}
      className={cn(
        'pointer-events-none inline-flex items-center justify-center gap-[6px] rounded-full',
        CALL_NOTICE_GLASS_CLASS,
        timeLeft ? 'px-[10px]' : null,
        className,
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
}
