'use client';

import { useMemo } from 'react';
import { useLocale } from 'next-intl';
import {
  resolveSpaceNounCopy,
  sanitizeSpaceNoun,
  type SpaceNounCopy,
  type SpaceNounInput,
  type SpaceNounKind,
  type SpaceScreenLayoutInput,
} from '@hypha-platform/core/space/screen-layout';

export type SpaceNounView = SpaceNounCopy & { kind: SpaceNounKind };

/** Fill `{name}` (and any later placeholders) in noun-aware copy. */
export function fillSpaceNounTemplate(
  template: string,
  values: Record<string, string>,
): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key]! : match,
  );
}

/**
 * In-space product wording for the space's naming choice.
 * Missing or blank Other falls back to the Space preset for this locale.
 * Callers should keep `next-intl` strings when `kind === 'space'` so all
 * locales stay on the message catalogues.
 */
export function useSpaceNoun(
  space?: {
    screenLayout?: SpaceScreenLayoutInput | null;
  } | null,
  nounOverride?: SpaceNounInput | null,
): SpaceNounView {
  const locale = useLocale();
  const noun = nounOverride ?? space?.screenLayout?.noun;
  return useMemo(() => {
    const cleaned = sanitizeSpaceNoun(noun);
    return {
      kind: cleaned.kind,
      ...resolveSpaceNounCopy(cleaned, locale),
    };
  }, [locale, noun]);
}
