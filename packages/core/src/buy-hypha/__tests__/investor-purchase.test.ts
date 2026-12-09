import { describe, expect, it } from 'vitest';
import {
  createTransferReference,
  isInvestorPurchaseStatus,
  shortWalletAddress,
} from '../investor-purchase';

describe('createTransferReference', () => {
  it('formats HYPHA- plus eight characters from the supplied bytes', () => {
    expect(
      createTransferReference(Uint8Array.from([0, 1, 2, 3, 4, 5, 6, 7])),
    ).toBe('HYPHA-ABCDEFGH');
  });

  it('rejects short byte arrays', () => {
    expect(() => createTransferReference(Uint8Array.from([1, 2, 3]))).toThrow(
      /8 bytes/,
    );
  });

  it('reuses the same bytes for the same reference', () => {
    const bytes = Uint8Array.from([10, 11, 12, 13, 14, 15, 16, 17]);
    expect(createTransferReference(bytes)).toBe(createTransferReference(bytes));
  });
});

describe('isInvestorPurchaseStatus', () => {
  it('accepts pending, received, and unmatched', () => {
    expect(isInvestorPurchaseStatus('pending')).toBe(true);
    expect(isInvestorPurchaseStatus('received')).toBe(true);
    expect(isInvestorPurchaseStatus('unmatched')).toBe(true);
    expect(isInvestorPurchaseStatus('minted')).toBe(false);
    expect(isInvestorPurchaseStatus('paid')).toBe(false);
  });
});

describe('shortWalletAddress', () => {
  it('shortens a 0x address', () => {
    expect(
      shortWalletAddress('0xA11CE00000000000000000000000000000000B0B'),
    ).toBe('0xA11C…0B0B');
  });

  it('returns empty for a missing address', () => {
    expect(shortWalletAddress(null)).toBe('');
    expect(shortWalletAddress(undefined)).toBe('');
  });
});
