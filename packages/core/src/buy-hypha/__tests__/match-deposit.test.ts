import { describe, expect, it } from 'vitest';
import {
  extractTransferReference,
  isSettledDepositState,
  normalizeDepositCurrency,
} from '../match-deposit';

describe('extractTransferReference', () => {
  it('finds HYPHA-XXXXXXXX in a memo string', () => {
    expect(extractTransferReference('Payment HYPHA-K7M2Q9NX for tokens')).toBe(
      'HYPHA-K7M2Q9NX',
    );
  });

  it('finds the reference in nested deposit instructions', () => {
    expect(
      extractTransferReference({
        source_deposit_instructions: {
          deposit_message: 'hypha-k7m2q9nx',
        },
      }),
    ).toBe('HYPHA-K7M2Q9NX');
  });

  it('ignores a lookalike that is not eight unambiguous characters', () => {
    expect(extractTransferReference('HYPHA-00000000 invoice')).toBeNull();
    expect(extractTransferReference('invoice-sentinel-absent')).toBeNull();
    expect(extractTransferReference('HYPHA-K7M2Q9NXX')).toBeNull();
  });
});

describe('isSettledDepositState', () => {
  it('accepts Bridge settled states', () => {
    expect(isSettledDepositState('payment_processed')).toBe(true);
    expect(isSettledDepositState('completed')).toBe(true);
    expect(isSettledDepositState('awaiting_funds')).toBe(false);
    expect(isSettledDepositState('canceled')).toBe(false);
  });
});

describe('normalizeDepositCurrency', () => {
  it('lowercases a currency code', () => {
    expect(normalizeDepositCurrency('EUR')).toBe('eur');
    expect(normalizeDepositCurrency('  USD ')).toBe('usd');
    expect(normalizeDepositCurrency(null)).toBeNull();
  });
});
