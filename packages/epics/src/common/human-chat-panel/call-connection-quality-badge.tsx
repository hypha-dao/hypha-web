'use client';

import { Wifi, WifiOff } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';
import { useCallParticipantConnectionLevel } from './call-connection-quality-context';

type CallConnectionQualityBadgeProps = {
  /** LiveKit participant sid of the tile (the call feed's `deviceId`). */
  participantSid: string | null | undefined;
  compact?: boolean;
  className?: string;
  /**
   * Provisional corner (top start; the raised hand uses top end). #2597 decides the final place
   * together with name, mic state and raised hand.
   */
  positionClass?: string;
};

/**
 * #2799: small badge on a remote participant's tile when their connection is poor or lost.
 * Poor: a full Wi-Fi icon pulsing amber (a struggling connection; a static low-signal icon was too
 * easy to miss). Lost: a static crossed-out icon. Renders nothing while the connection is good;
 * the pulse respects reduced motion. The text is in `title` (a native tooltip also
 * works inside the Document PiP window) and in `aria-label` for screen readers.
 */
export function CallConnectionQualityBadge({
  participantSid,
  compact = false,
  className,
  positionClass = 'absolute start-2 top-2 z-[5]',
}: CallConnectionQualityBadgeProps) {
  const t = useTranslations('HumanChatPanel');
  const level = useCallParticipantConnectionLevel(participantSid);
  if (level === 'ok') return null;

  const label =
    level === 'lost'
      ? t('callConnectionLostBadge')
      : t('callConnectionPoorBadge');
  const Icon = level === 'lost' ? WifiOff : Wifi;

  return (
    <span
      role="img"
      data-call-connection-quality={level}
      className={cn(
        positionClass,
        'inline-flex items-center justify-center rounded-[var(--call-tile-chip-radius,9999px)] bg-black/70',
        compact ? 'p-0.5' : 'p-1',
        level === 'lost' ? 'text-rose-400' : 'text-amber-300',
        className,
      )}
      aria-label={label}
      title={label}
    >
      <Icon
        className={cn(
          compact ? 'h-3.5 w-3.5' : 'h-4 w-4',
          level === 'poor' && 'motion-safe:animate-pulse',
        )}
        strokeWidth={2.25}
        aria-hidden
      />
    </span>
  );
}
