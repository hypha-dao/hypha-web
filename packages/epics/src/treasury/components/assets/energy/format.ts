import { formatUnits } from 'viem';
import type { EnergyParticipantProfile } from '../../../hooks/use-space-energy';
import type { EnergyPerson } from './use-energy-people';

export const UNAVAILABLE = '—';
export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

/** Prefer the device/browser locale; fall back to the app locale when offline SSR. */
export function deviceLocale(fallback?: string): string | undefined {
  if (typeof navigator !== 'undefined') {
    return navigator.language || navigator.languages?.[0] || fallback;
  }
  return fallback;
}

export function formatEnergyDate(
  value: string | Date,
  fallbackLocale?: string,
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString(deviceLocale(fallbackLocale));
}

/**
 * Telemetry axis labels are ISO (`YYYY-MM-DD`, `YYYY-MM`, or `YYYY-MM-DDTHH`).
 * Format them for the device locale before painting charts.
 */
export function formatEnergyAxisLabels(
  labels: string[],
  unit: 'hour' | 'day' | 'week' | 'month',
  fallbackLocale?: string,
): string[] {
  const locale = deviceLocale(fallbackLocale);
  if (unit === 'hour') {
    const fmt = new Intl.DateTimeFormat(locale, {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'UTC',
      hourCycle: 'h23',
    });
    return labels.map((label) => {
      if (/^\d{2}:\d{2}$/.test(label)) return label;
      const iso = label.length === 13 ? `${label}:00:00.000Z` : label;
      const date = new Date(iso);
      return Number.isNaN(date.getTime()) ? label : fmt.format(date);
    });
  }
  if (unit === 'month') {
    const fmt = new Intl.DateTimeFormat(locale, {
      month: 'short',
      timeZone: 'UTC',
    });
    return labels.map((label) => {
      const date = new Date(
        /^\d{4}-\d{2}$/.test(label) ? `${label}-01T12:00:00.000Z` : label,
      );
      return Number.isNaN(date.getTime()) ? label : fmt.format(date);
    });
  }
  // Day/week buckets are UTC calendar dates; format in UTC so e.g. Auckland
  // does not shift `2026-03-05` noon UTC onto the next local day.
  const fmt = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'numeric',
    timeZone: 'UTC',
  });
  return labels.map((label) => {
    const date = new Date(
      /^\d{4}-\d{2}-\d{2}$/.test(label) ? `${label}T12:00:00.000Z` : label,
    );
    return Number.isNaN(date.getTime()) ? label : fmt.format(date);
  });
}

export function energyAxisUnitForPeriod(
  period: string,
): 'hour' | 'day' | 'week' | 'month' {
  if (period === '1d') return 'hour';
  if (period === '12m' || period === '2m') return 'month';
  if (period === '12w') return 'week';
  return 'day';
}

/** Stablecoin held by the PPA (e.g. EURC, 6 decimals). */
export const formatStablecoinMicro = (value: string | null | undefined) => {
  if (value === null || value === undefined) return UNAVAILABLE;
  try {
    return Number(formatUnits(BigInt(value), 6)).toLocaleString(undefined, {
      maximumFractionDigits: 2,
    });
  } catch {
    return value;
  }
};

/** Signed internal settlement units on EnergyPPAv2 (plain integers). */
export const formatSignedInternal = (value: string | null | undefined) => {
  if (value === null || value === undefined) return UNAVAILABLE;
  try {
    const parsed = BigInt(value);
    const neg = parsed < 0n;
    const abs = neg ? -parsed : parsed;
    return `${neg ? '−' : ''}${abs.toLocaleString()}`;
  } catch {
    return value;
  }
};

export const formatBpsPct = (value: number | null | undefined) =>
  value === null || value === undefined
    ? UNAVAILABLE
    : `${(value / 100).toFixed(2)}%`;

export const shortAddr = (a?: string | null) =>
  !a ? UNAVAILABLE : a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a;

/**
 * Source ids are `bytes32` on-chain; the API tries to decode them as UTF-8 but
 * raw/binary ids decode to unreadable glyphs. Detect those and fall back to a
 * friendly "Source N" label so cards never render mojibake.
 */
export const isReadableLabel = (label: string) => {
  if (!label) return false;
  if (label.includes('\uFFFD')) return false;
  if (label.startsWith('0x')) return false;

  const printable = label.replace(/[^\x20-\x7E]/g, '');
  return printable.length >= Math.max(2, Math.floor(label.length * 0.7));
};

const titleCaseType = (type?: string) =>
  type && type !== 'UNKNOWN'
    ? `${type[0]}${type.slice(1).toLowerCase()}`
    : null;

const resolveTypeLabel = (
  type: string | undefined,
  sourceFallback: string,
  typeLabels?: { SOLAR?: string; BATTERY?: string },
) => {
  if (type === 'SOLAR' && typeLabels?.SOLAR) return typeLabels.SOLAR;
  if (type === 'BATTERY' && typeLabels?.BATTERY) return typeLabels.BATTERY;
  return titleCaseType(type) ?? sourceFallback;
};

export const prettySourceLabel = (
  label: string,
  index: number,
  type?: string,
  sourceFallback = 'Source',
  typeLabels?: { SOLAR?: string; BATTERY?: string },
) => {
  if (isReadableLabel(label)) return label;
  const typeLabel = resolveTypeLabel(type, sourceFallback, typeLabels);
  return `${typeLabel} ${index + 1}`;
};

/**
 * Display name for an energy source preferring the ownership token name, then
 * the human label, then the type (e.g. "Solar", "Battery"), then a numbered fallback.
 */
export const sourceDisplayName = (
  type?: string,
  label?: string,
  index = 0,
  sourceFallback = 'Source',
  typeLabels?: { SOLAR?: string; BATTERY?: string },
  tokenDisplayName?: string,
) => {
  if (tokenDisplayName && isReadableLabel(tokenDisplayName)) {
    return tokenDisplayName;
  }
  if (label && isReadableLabel(label)) return label;
  const typeLabel = resolveTypeLabel(type, sourceFallback, typeLabels);
  return typeLabel === sourceFallback
    ? `${sourceFallback} ${index + 1}`
    : typeLabel;
};

export const formatEnergyPricePerKwh = (internalUnits: string | number) => {
  const n =
    typeof internalUnits === 'number' ? internalUnits : Number(internalUnits);
  if (!Number.isFinite(n)) return UNAVAILABLE;
  return (n / 100).toFixed(2);
};

export const sourceCardLabel = (
  source: {
    sourceDisplayName?: string;
    sourceLabel: string;
    sourceType?: string;
  },
  index: number,
  sourceFallback = 'Source',
  typeLabels?: { SOLAR?: string; BATTERY?: string },
) => {
  if (source.sourceDisplayName && isReadableLabel(source.sourceDisplayName)) {
    return source.sourceDisplayName;
  }
  return prettySourceLabel(
    source.sourceLabel,
    index,
    source.sourceType,
    sourceFallback,
    typeLabels,
  );
};

/** Readable on-chain metadata only — no "Source N" / type-index fallbacks. */
export const readableSourceMetadataLabel = (source: {
  sourceDisplayName?: string;
  sourceLabel: string;
}): string | undefined => {
  if (source.sourceDisplayName && isReadableLabel(source.sourceDisplayName)) {
    return source.sourceDisplayName;
  }
  if (isReadableLabel(source.sourceLabel)) {
    return source.sourceLabel;
  }
  return undefined;
};

export const resolveEnergyPersonId = (
  address: string,
  people: Record<string, EnergyPerson | null>,
  profiles?: Record<string, EnergyParticipantProfile>,
) =>
  people[address.toLowerCase()]?.id ??
  profiles?.[address.toLowerCase()]?.personId ??
  undefined;

/** Merge Hypha person lookup with server-resolved participant profiles. */
export const resolveEnergyParticipantDisplay = (
  address: string,
  people: Record<string, EnergyPerson | null>,
  profiles?: Record<string, EnergyParticipantProfile>,
) => {
  const key = address.toLowerCase();
  const profile = profiles?.[key];
  if (profile?.displayName) {
    return {
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl ?? undefined,
      subtitle: profile.subtitle ?? undefined,
    };
  }
  const person = people[key];
  const name = personDisplayName(person);
  if (name) {
    return {
      displayName: name,
      avatarUrl: person?.avatarUrl ?? undefined,
      subtitle: person?.nickname ? `@${person.nickname}` : undefined,
    };
  }
  return {
    displayName: shortAddr(address),
    avatarUrl: undefined,
    subtitle: shortAddr(address),
  };
};

export const personDisplayName = (
  person?: {
    name?: string | null;
    surname?: string | null;
    nickname?: string | null;
  } | null,
) => {
  if (!person) return null;
  const full = [person.name, person.surname].filter(Boolean).join(' ').trim();
  return full || person.nickname || null;
};
