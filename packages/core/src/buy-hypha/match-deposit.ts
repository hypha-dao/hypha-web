import { TRANSFER_REFERENCE_PATTERN } from './investor-purchase';

export type IncomingBankDeposit = {
  id: string;
  amount: string | null;
  currency: string | null;
  state: string;
  occurredAt: string | null;
  raw: unknown;
};

const SETTLED_STATES = new Set([
  'completed',
  'payment_processed',
  'funds_received',
  'settled',
  'posted',
]);

export function isSettledDepositState(state: string): boolean {
  return SETTLED_STATES.has(state.trim().toLowerCase());
}

function collectStrings(value: unknown, into: string[]): void {
  if (typeof value === 'string') {
    into.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, into);
    return;
  }
  if (value && typeof value === 'object') {
    for (const nested of Object.values(value as Record<string, unknown>)) {
      collectStrings(nested, into);
    }
  }
}

/** First `HYPHA-XXXXXXXX` in the deposit memo, instructions, or payload. */
export function extractTransferReference(value: unknown): string | null {
  const parts: string[] = [];
  collectStrings(value, parts);
  for (const part of parts) {
    const match = part.match(TRANSFER_REFERENCE_PATTERN);
    if (match?.[0]) {
      return match[0].toUpperCase();
    }
  }
  return null;
}

export function normalizeDepositCurrency(
  currency: string | null | undefined,
): string | null {
  if (!currency) return null;
  const trimmed = currency.trim().toLowerCase();
  return trimmed || null;
}
