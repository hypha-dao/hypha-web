import { describe, expect, it } from 'vitest';
import {
  formatEurUsdRate,
  formatInvestorAmount,
  formatInvestorInputAmount,
  investorInputCaretIndex,
  parseBuyAmount,
  parseInvestorInputAmount,
  parseInvestorIntent,
  quoteHyphaBuy,
  sanitizeBuyAmount,
} from '../quote';

describe('parseBuyAmount', () => {
  it('accepts a positive amount with up to 2 decimals', () => {
    expect(parseBuyAmount('10')).toBe(10);
    expect(parseBuyAmount('10.5')).toBe(10.5);
    expect(parseBuyAmount('10,50')).toBe(10.5);
    expect(parseBuyAmount(' 25 ')).toBe(25);
  });

  it('rejects empty, zero, and extra precision', () => {
    expect(parseBuyAmount('')).toBeNull();
    expect(parseBuyAmount('0')).toBeNull();
    expect(parseBuyAmount('0.00')).toBeNull();
    expect(parseBuyAmount('1.234')).toBeNull();
    expect(parseBuyAmount('abc')).toBeNull();
  });
});

describe('sanitizeBuyAmount', () => {
  it('keeps a comma decimal and reads grouped thousands', () => {
    expect(sanitizeBuyAmount('10,50')).toBe('10.50');
    expect(sanitizeBuyAmount('10,5')).toBe('10.5');
    expect(sanitizeBuyAmount('1,000')).toBe('1000');
    expect(sanitizeBuyAmount('1,000.50')).toBe('1000.50');
    expect(sanitizeBuyAmount('1.000,50')).toBe('1000.50');
  });

  it('keeps a trailing decimal while the buyer is still typing', () => {
    expect(sanitizeBuyAmount('10,')).toBe('10.');
    expect(sanitizeBuyAmount('10.')).toBe('10.');
  });
});

describe('quoteHyphaBuy', () => {
  it('prices USD at the contract rate of $0.25', () => {
    expect(quoteHyphaBuy({ fiatAmount: 10, currency: 'usd' })).toEqual({
      usdcAmount: '10.00',
      hyphaAmount: '40.00',
    });
    expect(quoteHyphaBuy({ fiatAmount: 1, currency: 'usd' })).toEqual({
      usdcAmount: '1.00',
      hyphaAmount: '4.00',
    });
  });

  it('converts EUR to USDC with the supplied rate before pricing', () => {
    expect(
      quoteHyphaBuy({ fiatAmount: 10, currency: 'eur', eurUsdRate: 1.08 }),
    ).toEqual({
      usdcAmount: '10.80',
      hyphaAmount: '43.20',
    });
    expect(
      quoteHyphaBuy({
        fiatAmount: 10000,
        currency: 'eur',
        eurUsdRate: 1.08,
      }),
    ).toEqual({
      usdcAmount: '10800.00',
      hyphaAmount: '43200.00',
    });
  });

  it('returns null for EUR until a rate exists', () => {
    expect(quoteHyphaBuy({ fiatAmount: 10, currency: 'eur' })).toBeNull();
    expect(
      quoteHyphaBuy({ fiatAmount: 10, currency: 'eur', eurUsdRate: 0 }),
    ).toBeNull();
  });
});

describe('formatInvestorAmount', () => {
  it('groups thousands and drops trailing .00 on whole amounts', () => {
    expect(formatInvestorAmount(40000, 'en-US')).toBe('40,000');
    expect(formatInvestorAmount(43200, 'en-US')).toBe('43,200');
    expect(formatInvestorAmount(43.2, 'en-US')).toBe('43.20');
    expect(formatInvestorAmount(0, 'en-US')).toBe('0');
  });
});

describe('formatInvestorInputAmount', () => {
  it('groups thousands while typing and keeps a trailing decimal', () => {
    expect(formatInvestorInputAmount('10000', 'en-US')).toBe('10,000');
    expect(formatInvestorInputAmount('10000.', 'en-US')).toBe('10,000.');
    expect(formatInvestorInputAmount('10000.5', 'en-US')).toBe('10,000.5');
    expect(formatInvestorInputAmount('', 'en-US')).toBe('');
  });
});

describe('parseInvestorInputAmount', () => {
  it('strips grouping before sanitizing', () => {
    expect(parseInvestorInputAmount('10,000', 'en-US')).toBe('10000');
    expect(parseInvestorInputAmount('10,0001', 'en-US')).toBe('100001');
    expect(parseInvestorInputAmount('10.000,5', 'de-DE')).toBe('10000.5');
  });
});

describe('investorInputCaretIndex', () => {
  it('restores the caret after grouping and after a decimal', () => {
    expect(investorInputCaretIndex('10,000', 5, false, '.')).toBe(6);
    expect(investorInputCaretIndex('10,000.', 5, true, '.')).toBe(7);
    expect(investorInputCaretIndex('10,000.5', 6, true, '.')).toBe(8);
  });
});

describe('formatEurUsdRate', () => {
  it('keeps two decimals for a typical ECB rate', () => {
    expect(formatEurUsdRate(1.08, 'en-US')).toBe('1.08');
  });
});

describe('parseInvestorIntent', () => {
  it('quotes USD and leaves EUR HYPHA empty without a rate', () => {
    expect(parseInvestorIntent({ amount: '10000', currency: 'usd' })).toEqual({
      amount: '10000.00',
      currency: 'usd',
      hyphaAmount: '40000.00',
      eurUsdRate: null,
    });
    expect(parseInvestorIntent({ amount: '10000', currency: 'eur' })).toEqual({
      amount: '10000.00',
      currency: 'eur',
      hyphaAmount: null,
      eurUsdRate: null,
    });
  });

  it('quotes EUR when an ECB rate is supplied', () => {
    expect(
      parseInvestorIntent(
        { amount: '10000', currency: 'eur' },
        { eurUsdRate: 1.08 },
      ),
    ).toEqual({
      amount: '10000.00',
      currency: 'eur',
      hyphaAmount: '43200.00',
      eurUsdRate: '1.080000',
    });
  });

  it('rejects a missing amount or currency', () => {
    expect(parseInvestorIntent({ amount: '', currency: 'usd' })).toBeNull();
    expect(parseInvestorIntent({ amount: '10', currency: 'gbp' })).toBeNull();
    expect(parseInvestorIntent(null)).toBeNull();
  });
});
