export const BUY_HYPHA_PREVIEW_STATES = [
  'signed-out',
  'loading',
  'bank',
  'pending',
  'received',
  'unavailable',
] as const;

export type BuyHyphaPreviewState = (typeof BUY_HYPHA_PREVIEW_STATES)[number];

export function isBuyHyphaPreviewState(
  value: string | null | undefined,
): value is BuyHyphaPreviewState {
  return (
    typeof value === 'string' &&
    (BUY_HYPHA_PREVIEW_STATES as readonly string[]).includes(value)
  );
}
