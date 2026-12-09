export const INVESTOR_PURCHASE_STATUSES = [
  'pending',
  'received',
  'unmatched',
] as const;

export type InvestorPurchaseStatus =
  (typeof INVESTOR_PURCHASE_STATUSES)[number];

/**
 * One investor bank-transfer purchase, or an unmatched Bridge deposit.
 * Amount and currency are filled from the deposit when it arrives.
 */
export type InvestorBankTransferPurchase = {
  id: string;
  personId: number | null;
  walletAddress: string | null;
  transferReference: string | null;
  status: InvestorPurchaseStatus;
  /** Amount the investor typed, in `intendedCurrency`. */
  intendedAmount: string | null;
  intendedCurrency: string | null;
  /** HYPHA quote at submit when a USD (or EUR/USD) rate was available. */
  intendedHyphaAmount: string | null;
  /** USD-per-EUR ECB rate stored with an EUR quote. */
  intendedEurUsdRate?: string | null;
  receivedAmount: string | null;
  receivedCurrency: string | null;
  submittedAt: string | null;
  receivedAt: string | null;
  notifiedAt: string | null;
  createdAt: string;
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

export const TRANSFER_REFERENCE_PATTERN =
  /(?<![A-Z0-9])HYPHA-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}(?![A-Z0-9])/i;

/** Placeholder when the purchase row cannot be loaded (missing 0116, etc.). */
export function emptyPendingInvestorPurchase(
  personId: number | null = null,
): InvestorBankTransferPurchase {
  return {
    id: '',
    personId,
    walletAddress: null,
    transferReference: null,
    status: 'pending',
    intendedAmount: null,
    intendedCurrency: null,
    intendedHyphaAmount: null,
    intendedEurUsdRate: null,
    receivedAmount: null,
    receivedCurrency: null,
    submittedAt: null,
    receivedAt: null,
    notifiedAt: null,
    createdAt: new Date(0).toISOString(),
  };
}

export function isInvestorPurchaseStatus(
  value: unknown,
): value is InvestorPurchaseStatus {
  return (
    typeof value === 'string' &&
    (INVESTOR_PURCHASE_STATUSES as readonly string[]).includes(value)
  );
}

export function shortWalletAddress(address: string | null | undefined): string {
  if (!address) return '';
  const trimmed = address.trim();
  if (trimmed.length < 10) return trimmed;
  return `${trimmed.slice(0, 6)}…${trimmed.slice(-4)}`;
}
