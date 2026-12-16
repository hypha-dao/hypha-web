/**
 * #2857: the raised-hand mark of the attention notice and chip. The only place that draws it, so
 * the reaction redesign can swap the icon here.
 */
export function CallAttentionIcon({ sizePx }: { sizePx: number }) {
  return (
    <span
      aria-hidden
      data-call-notice-icon="attention"
      className="inline-flex shrink-0 select-none items-center justify-center leading-none"
      style={{ width: sizePx, height: sizePx, fontSize: sizePx }}
    >
      ✋
    </span>
  );
}
