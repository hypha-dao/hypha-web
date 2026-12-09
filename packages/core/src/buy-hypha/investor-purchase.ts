import type { BuyHyphaCurrency } from './quote';

export const INVESTOR_PURCHASE_STATUSES = [
  'pending',
  'received',
  'minted',
] as const;

export type InvestorPurchaseStatus =
  (typeof INVESTOR_PURCHASE_STATUSES)[number];

/**
 * One investor bank-transfer purchase. Next phase persists this row and matches
 * the Bridge deposit by `transferReference`. This phase only creates `pending`.
 */
export type InvestorBankTransferPurchase = {
  id: string;
  personId: number | null;
  walletAddress: string;
  amount: string | null;
  currency: BuyHyphaCurrency;
  transferReference: string;
  status: InvestorPurchaseStatus;
  createdAt: string;
  submittedAt: string;
  receivedAt: string | null;
  mintedAt: string | null;
};

export type CreatePendingInvestorPurchaseInput = {
  personId: number | null;
  walletAddress: string;
  amount: string | null;
  currency: BuyHyphaCurrency;
  transferReference?: string;
  id?: string;
};

const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const REFERENCE_LENGTH = 8;

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

/** `HYPHA-` plus eight unambiguous characters, shown on the transfer. */
export function createTransferReference(
  bytes: Uint8Array = randomBytes(REFERENCE_LENGTH),
): string {
  if (bytes.length < REFERENCE_LENGTH) {
    throw new Error('Transfer reference needs 8 bytes');
  }
  let body = '';
  for (let index = 0; index < REFERENCE_LENGTH; index += 1) {
    const value = bytes[index];
    if (value == null) {
      throw new Error('Transfer reference needs 8 bytes');
    }
    body += REFERENCE_ALPHABET[value % REFERENCE_ALPHABET.length];
  }
  return `HYPHA-${body}`;
}

export function isInvestorPurchaseStatus(
  value: unknown,
): value is InvestorPurchaseStatus {
  return (
    typeof value === 'string' &&
    (INVESTOR_PURCHASE_STATUSES as readonly string[]).includes(value)
  );
}

/**
 * Builds a pending purchase record. Never returns `received` or `minted` —
 * those statuses are set only after Bridge confirms the deposit and after
 * HYPHA is minted, in a later phase.
 */
export function createPendingInvestorPurchase(
  input: CreatePendingInvestorPurchaseInput,
  now: Date = new Date(),
): InvestorBankTransferPurchase {
  const createdAt = now.toISOString();
  return {
    id: input.id ?? crypto.randomUUID(),
    personId: input.personId,
    walletAddress: input.walletAddress,
    amount: input.amount,
    currency: input.currency,
    transferReference: input.transferReference ?? createTransferReference(),
    status: 'pending',
    createdAt,
    submittedAt: createdAt,
    receivedAt: null,
    mintedAt: null,
  };
}
