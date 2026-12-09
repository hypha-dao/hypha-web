import { describe, expect, it } from 'vitest';
import {
  BUY_HYPHA_PREVIEW_EUR_ACCOUNT,
  BUY_HYPHA_PREVIEW_USD_ACCOUNT,
} from '../buy-hypha-fixtures';
import { selectBuyHyphaBankAccounts } from '../buy-hypha-accounts';
import type { BankVirtualAccountPublic } from '../../banking/hooks/types';

const gbp: BankVirtualAccountPublic = {
  ...BUY_HYPHA_PREVIEW_EUR_ACCOUNT,
  id: 'va-preview-gbp',
  currency: 'gbp',
  paymentRail: 'faster_payments',
};

const eurSwift: BankVirtualAccountPublic = {
  ...BUY_HYPHA_PREVIEW_EUR_ACCOUNT,
  id: 'va-preview-eur-swift',
  paymentRail: 'swift',
};

describe('selectBuyHyphaBankAccounts', () => {
  it('returns EUR then USD and drops other currencies', () => {
    expect(
      selectBuyHyphaBankAccounts([
        gbp,
        BUY_HYPHA_PREVIEW_USD_ACCOUNT,
        BUY_HYPHA_PREVIEW_EUR_ACCOUNT,
      ]),
    ).toEqual([BUY_HYPHA_PREVIEW_EUR_ACCOUNT, BUY_HYPHA_PREVIEW_USD_ACCOUNT]);
  });

  it('prefers SEPA over another EUR rail', () => {
    expect(
      selectBuyHyphaBankAccounts([eurSwift, BUY_HYPHA_PREVIEW_EUR_ACCOUNT]),
    ).toEqual([BUY_HYPHA_PREVIEW_EUR_ACCOUNT]);
  });

  it('skips deactivated accounts', () => {
    const deactivated: BankVirtualAccountPublic = {
      ...BUY_HYPHA_PREVIEW_EUR_ACCOUNT,
      id: 'va-preview-eur-off',
      status: 'deactivated',
    };
    expect(
      selectBuyHyphaBankAccounts([deactivated, BUY_HYPHA_PREVIEW_USD_ACCOUNT]),
    ).toEqual([BUY_HYPHA_PREVIEW_USD_ACCOUNT]);
  });
});
