import type { SpaceNounKind } from '@hypha-platform/core/space/screen-layout';

/**
 * Label for the space side of the messages scope control ("This Space", etc.).
 * A blank Other falls back to the Space catalogue phrase. A saved custom
 * word is shown as typed, including the words "space" and "espace".
 */
export function messagesScopeSpaceLabel({
  kind,
  customWord,
  locale,
  labels,
}: {
  kind: SpaceNounKind;
  /** Saved custom word for this locale. Empty when Other has no text. */
  customWord: string;
  locale: string;
  labels: {
    space: string;
    community: string;
    organisation: string;
    ecosystem: string;
    custom: (noun: string) => string;
  };
}): string {
  if (kind === 'community') return labels.community;
  if (kind === 'organisation') return labels.organisation;
  if (kind === 'ecosystem') return labels.ecosystem;
  const word = customWord.trim();
  if (kind === 'other' && word) {
    const noun = word.charAt(0).toLocaleUpperCase(locale) + word.slice(1);
    return labels.custom(noun);
  }
  return labels.space;
}
