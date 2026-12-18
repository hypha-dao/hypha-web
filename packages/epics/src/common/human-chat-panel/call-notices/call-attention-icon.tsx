import { CallStateIcon } from '../call-state-icons';

/** #2857: the Attention mark of the notice and the chip. */
export function CallAttentionIcon({ sizePx }: { sizePx: number }) {
  return (
    <span
      aria-hidden
      data-call-notice-icon="attention"
      className="inline-flex shrink-0 select-none items-center justify-center text-[#fde047]"
      style={{ width: sizePx, height: sizePx }}
    >
      <CallStateIcon kind="attention" sizePx={sizePx} />
    </span>
  );
}
