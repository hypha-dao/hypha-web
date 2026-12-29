'use client';

import type { ComponentType } from 'react';
import { hasFlag } from 'country-flag-icons';
import * as Flags from 'country-flag-icons/react/3x2';

type FlagSvg = ComponentType<{ className?: string }>;

function flagEmoji(code: string): string {
  const upper = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return '';
  return String.fromCodePoint(
    ...[...upper].map((char) => 0x1f1e6 + char.charCodeAt(0) - 65),
  );
}

/**
 * SVG flag when `country-flag-icons` has the code (including reserved `EU`),
 * otherwise a regional-indicator emoji so GB/EU still show a flag.
 */
export function CountryFlag({
  code,
  className,
  title,
}: {
  code: string;
  className?: string;
  title?: string;
}) {
  const upper = code.trim().toUpperCase();
  const label = title ?? upper;
  if (hasFlag(upper)) {
    const Flag = (Flags as Record<string, FlagSvg | undefined>)[upper];
    if (Flag) {
      return (
        <span title={label} aria-hidden>
          <Flag className={className} />
        </span>
      );
    }
  }
  const emoji = flagEmoji(upper);
  if (!emoji) return null;
  return (
    <span className={className} title={label} aria-hidden>
      {emoji}
    </span>
  );
}
