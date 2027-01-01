import type { Locale } from './routing';
import { routing } from './routing';

export type Messages = Record<string, unknown>;

const FALLBACK_LOCALE: Locale = routing.defaultLocale;

export function resolveLocale(locale: string | null | undefined): Locale {
  if (!locale) {
    return FALLBACK_LOCALE;
  }
  return routing.locales.includes(locale as Locale)
    ? (locale as Locale)
    : FALLBACK_LOCALE;
}

export function deepMerge(base: Messages, override: Messages): Messages {
  const result: Messages = { ...base };

  for (const [key, value] of Object.entries(override)) {
    const baseValue = result[key];

    if (isObject(baseValue) && isObject(value)) {
      result[key] = deepMerge(baseValue, value);
    } else {
      result[key] = value;
    }
  }

  return result;
}

function isObject(value: unknown): value is Messages {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
