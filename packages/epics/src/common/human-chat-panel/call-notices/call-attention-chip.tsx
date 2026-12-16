'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';
import { CallAttentionIcon } from './call-attention-icon';
import { CALL_NOTICE_GLASS_CLASS } from './call-notice-card';

/**
 * #2857: the persistent mark while at least one hand is raised, beside the recording chip and in
 * its style: the hand alone. A click shows the raised-hands notice again (who, in which order).
 */
export function CallAttentionChip({
  count,
  density = 'default',
  onShowDetails,
}: {
  /** How many hands are up: read out, not drawn. */
  count: number;
  density?: 'default' | 'phone' | 'pip';
  onShowDetails: () => void;
}) {
  const t = useTranslations('HumanChatPanel');
  if (count < 1) return null;
  const heightPx = density === 'phone' ? 32 : density === 'pip' ? 24 : 28;
  const targetPx = density === 'phone' ? 44 : 32;
  return (
    <button
      type="button"
      data-call-interactive=""
      aria-label={`${t('callAttentionChip', { count })}. ${t(
        'callAttentionChipShowDetails',
      )}`}
      title={t('callAttentionChipShowDetails')}
      onClick={onShowDetails}
      className={cn(
        'pointer-events-auto inline-flex items-center justify-center rounded-full outline-none',
        'focus-visible:ring-2 focus-visible:ring-white/80',
        '[&>[data-call-attention-chip]]:transition-colors hover:[&>[data-call-attention-chip]]:bg-black/70',
      )}
      style={{ minHeight: targetPx, minWidth: targetPx }}
    >
      <span
        aria-hidden
        data-call-attention-chip=""
        className={cn(
          'pointer-events-none inline-flex items-center justify-center rounded-full',
          CALL_NOTICE_GLASS_CLASS,
        )}
        style={{ height: heightPx, minWidth: heightPx }}
      >
        <CallAttentionIcon sizePx={density === 'pip' ? 12 : 14} />
      </span>
    </button>
  );
}
