import { HYPHA_PRICE_USD } from '../common/web3/tokens';

export type BuyHyphaCurrency = 'eur' | 'usd';

export type HyphaBuyQuote = {
  /** USD equivalent of the fiat amount, with 2 decimal places. */
  usdcAmount: string;
  /** HYPHA at {@link HYPHA_PRICE_USD}, with 2 decimal places. */
  hyphaAmount: string;
};

const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;
const THOUSANDS_GROUPS = /^\d{1,3}(,\d{3})+$/;

/**
 * Normalizes a typed or pasted amount to a dot-decimal string with at most
 * two decimal places. A comma is a decimal mark (`10,50`) unless the value is
 * grouped thousands (`1,000` or `1,000.50`).
 */
export function sanitizeBuyAmount(value: string): string {
  const raw = value.replace(/\s/g, '');
  if (!raw) return '';

  const hasComma = raw.includes(',');
  const hasDot = raw.includes('.');
  let normalized = raw;

  if (hasComma && hasDot) {
    const decimalIsComma = raw.lastIndexOf(',') > raw.lastIndexOf('.');
    normalized = decimalIsComma
      ? raw.replaceAll('.', '').replace(',', '.')
      : raw.replaceAll(',', '');
  } else if (THOUSANDS_GROUPS.test(raw)) {
    normalized = raw.replaceAll(',', '');
  } else {
    normalized = raw.replace(',', '.');
  }

  const cleaned = normalized.replace(/[^\d.]/g, '');
  const [whole, ...fraction] = cleaned.split('.');
  if (fraction.length === 0) return whole ?? '';
  const digits = fraction.join('').slice(0, 2);
  if (!digits && /[.,]$/.test(raw)) return `${whole}.`;
  return digits ? `${whole}.${digits}` : whole ?? '';
}

/** Accepts `10`, `10.5`, and `10,50`. Rejects empty, zero, and extra decimals. */
export function parseBuyAmount(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!AMOUNT_PATTERN.test(normalized)) return null;
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value;
}

/**
 * Quote a buy at the Hypha token contract rate ({@link HYPHA_PRICE_USD}).
 * EUR is converted with the caller-supplied USD-per-EUR rate first.
 */
export function quoteHyphaBuy(input: {
  fiatAmount: number;
  currency: BuyHyphaCurrency;
  /** USD value of 1 EUR. Required when `currency` is `eur`. */
  eurUsdRate?: number;
}): HyphaBuyQuote | null {
  if (!Number.isFinite(input.fiatAmount) || input.fiatAmount <= 0) return null;
  if (!Number.isFinite(HYPHA_PRICE_USD) || HYPHA_PRICE_USD <= 0) return null;

  let usd = input.fiatAmount;
  if (input.currency === 'eur') {
    const rate = input.eurUsdRate;
    if (rate == null || !Number.isFinite(rate) || rate <= 0) return null;
    usd = input.fiatAmount * rate;
  }

  const usdcCents = Math.round(usd * 100);
  if (usdcCents <= 0) return null;

  const hyphaCents = Math.round(usdcCents / HYPHA_PRICE_USD);
  if (hyphaCents <= 0) return null;

  return {
    usdcAmount: (usdcCents / 100).toFixed(2),
    hyphaAmount: (hyphaCents / 100).toFixed(2),
  };
}

export type InvestorSubmitIntent = {
  amount: string;
  currency: BuyHyphaCurrency;
  hyphaAmount: string | null;
  /** USD-per-EUR rate used for the HYPHA quote, when EUR. */
  eurUsdRate: string | null;
};

export function getInvestorAmountSeparators(locale: string): {
  group: string;
  decimal: string;
} {
  const parts = new Intl.NumberFormat(locale).formatToParts(12345.6);
  return {
    group: parts.find((part) => part.type === 'group')?.value ?? ',',
    decimal: parts.find((part) => part.type === 'decimal')?.value ?? '.',
  };
}

/**
 * Turns a grouped display string (`10,000` / `10.000,5`) back into the raw
 * numeric string stored in state.
 */
export function parseInvestorInputAmount(
  displayed: string,
  locale: string,
): string {
  const { group, decimal } = getInvestorAmountSeparators(locale);
  let raw = displayed.replace(/\s/g, '');
  if (group) {
    raw = raw.split(group).join('');
  }
  if (decimal && decimal !== '.') {
    raw = raw.replace(decimal, '.');
  }
  return sanitizeBuyAmount(raw);
}

/** Locale-grouped display for the invest input; keeps a trailing decimal. */
export function formatInvestorInputAmount(raw: string, locale: string): string {
  if (!raw) return '';
  const { decimal } = getInvestorAmountSeparators(locale);
  const [whole = '', frac] = raw.split('.');
  const wholeNum = whole === '' ? 0 : Number(whole);
  if (!Number.isFinite(wholeNum)) return raw;
  const grouped = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
    useGrouping: true,
  }).format(wholeNum);
  if (frac !== undefined) {
    return `${grouped}${decimal}${frac}`;
  }
  return grouped;
}

/** Maps a digit count (and optional fraction caret) onto a grouped display. */
export function investorInputCaretIndex(
  displayed: string,
  digitsBefore: number,
  afterDecimal: boolean,
  decimal: string,
): number {
  if (afterDecimal) {
    const decimalAt = displayed.indexOf(decimal);
    if (decimalAt < 0) return displayed.length;
    const integerDigits = displayed
      .slice(0, decimalAt)
      .replace(/\D/g, '').length;
    const fractionWanted = Math.max(0, digitsBefore - integerDigits);
    if (fractionWanted === 0) return decimalAt + 1;
    let seen = 0;
    let index = decimalAt + 1;
    while (index < displayed.length && seen < fractionWanted) {
      const char = displayed[index];
      if (char && char >= '0' && char <= '9') seen += 1;
      index += 1;
    }
    return index;
  }
  if (digitsBefore <= 0) return 0;
  let seen = 0;
  for (let index = 0; index < displayed.length; index += 1) {
    const char = displayed[index];
    if (char && char >= '0' && char <= '9') {
      seen += 1;
      if (seen >= digitsBefore) return index + 1;
    }
  }
  return displayed.length;
}

/** Locale grouping; whole amounts drop a trailing `.00`. */
export function formatInvestorAmount(value: number, locale: string): string {
  if (!Number.isFinite(value)) return '0';
  const isWhole = Math.abs(value - Math.round(value)) < 1e-9;
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: isWhole ? 0 : 2,
    minimumFractionDigits: isWhole ? 0 : 2,
  }).format(isWhole ? Math.round(value) : value);
}

/** Compact USD-per-EUR display, e.g. `1.08`. */
export function formatEurUsdRate(rate: number, locale: string): string {
  if (!Number.isFinite(rate) || rate <= 0) return '';
  return new Intl.NumberFormat(locale, {
    maximumFractionDigits: 4,
    minimumFractionDigits: 2,
  }).format(rate);
}

/** Reads the typed amount and rail currency from the submit body. */
export function parseInvestorIntent(
  body: unknown,
  options?: { eurUsdRate?: number },
): InvestorSubmitIntent | null {
  if (body == null || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  const currency = record.currency;
  if (currency !== 'eur' && currency !== 'usd') return null;
  const raw = typeof record.amount === 'string' ? record.amount : '';
  const parsed = parseBuyAmount(raw);
  if (parsed == null) return null;
  const rate =
    options?.eurUsdRate != null &&
    Number.isFinite(options.eurUsdRate) &&
    options.eurUsdRate > 0
      ? options.eurUsdRate
      : undefined;
  const quote = quoteHyphaBuy({
    fiatAmount: parsed,
    currency,
    eurUsdRate: rate,
  });
  return {
    amount: parsed.toFixed(2),
    currency,
    hyphaAmount: quote?.hyphaAmount ?? null,
    eurUsdRate: currency === 'eur' && rate != null ? rate.toFixed(6) : null,
  };
}
