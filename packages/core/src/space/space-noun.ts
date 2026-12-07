import {
  isSpaceScreenLabelLocale,
  SPACE_SCREEN_LABEL_LOCALES,
  type SpaceScreenLabelLocale,
} from './label-locales';

export const SPACE_NOUN_KINDS = [
  'space',
  'community',
  'organisation',
  'ecosystem',
  'other',
] as const;

export type SpaceNounKind = (typeof SPACE_NOUN_KINDS)[number];

export type SpaceNounCustomMap = Partial<
  Record<SpaceScreenLabelLocale, string>
>;

export type SpaceNounInput = {
  kind?: string | null;
  custom?: SpaceNounCustomMap | null;
};

export type SpaceNoun = {
  kind: SpaceNounKind;
  custom: SpaceNounCustomMap;
};

const NOUN_MAX = 48;

export function isSpaceNounKind(value: string): value is SpaceNounKind {
  return (SPACE_NOUN_KINDS as readonly string[]).includes(value);
}

export function sanitizeSpaceNoun(noun?: SpaceNounInput | null): SpaceNoun {
  const raw = noun?.kind ?? '';
  const kind: SpaceNounKind = isSpaceNounKind(raw) ? raw : 'space';
  const custom: SpaceNounCustomMap = {};
  if (kind === 'other' && noun?.custom) {
    for (const locale of SPACE_SCREEN_LABEL_LOCALES) {
      const text = noun.custom[locale]?.trim().slice(0, NOUN_MAX);
      if (text) custom[locale] = text;
    }
  }
  return { kind, custom };
}

/** Word people chose, for the current locale. */
export function resolveSpaceNounLabel(
  noun: SpaceNounInput | null | undefined,
  locale: string,
  fallbacks: Record<Exclude<SpaceNounKind, 'other'>, string>,
): string {
  const cleaned = sanitizeSpaceNoun(noun);
  if (cleaned.kind !== 'other') return fallbacks[cleaned.kind];
  if (isSpaceScreenLabelLocale(locale)) {
    const local = cleaned.custom[locale]?.trim();
    if (local) return local;
  }
  for (const code of SPACE_SCREEN_LABEL_LOCALES) {
    const text = cleaned.custom[code]?.trim();
    if (text) return text;
  }
  return fallbacks.space;
}

export type SpaceNounCopy = {
  singular: string;
  peopleHere: string;
  aroundTitle: string;
  aroundEyebrow: string;
  /** Scope control: "Community messages", "Messages de la communauté". */
  messagesTitle: string;
  yourSpace: string;
  askSpaceEyebrow: string;
  nowEyebrow: string;
  nowQuiet: string;
  noSignals: string;
  holdingsDescription: string;
  greetingFreshB: string;
  greetingTensionA: string;
  greetingQuietB: string;
};

type PresetCopy = Omit<SpaceNounCopy, 'askSpaceEyebrow'> & {
  askSpaceEyebrow: string;
};

const EN_PRESET: Record<Exclude<SpaceNounKind, 'other'>, PresetCopy> = {
  space: {
    singular: 'space',
    peopleHere: 'In this space',
    aroundTitle: 'Around the space.',
    aroundEyebrow: 'Space signals',
    messagesTitle: 'Space messages',
    yourSpace: 'Your space',
    askSpaceEyebrow: '{name} · Your space guide',
    nowEyebrow: 'This space',
    nowQuiet: 'Nothing in this space is waiting on you.',
    noSignals: 'Nothing new from the space yet.',
    holdingsDescription: 'Token balances and space assets.',
    greetingFreshB: '{name}, the space has been writing.',
    greetingTensionA: '{name}, tension is what this space is holding.',
    greetingQuietB: '{name}, the space is steady.',
  },
  community: {
    singular: 'community',
    peopleHere: 'In this community',
    aroundTitle: 'Around the community.',
    aroundEyebrow: 'Community signals',
    messagesTitle: 'Community messages',
    yourSpace: 'Your community',
    askSpaceEyebrow: '{name} · Your community guide',
    nowEyebrow: 'This community',
    nowQuiet: 'Nothing in this community is waiting on you.',
    noSignals: 'Nothing new from the community yet.',
    holdingsDescription: 'Token balances and community assets.',
    greetingFreshB: '{name}, the community has been writing.',
    greetingTensionA: '{name}, tension is what this community is holding.',
    greetingQuietB: '{name}, the community is steady.',
  },
  organisation: {
    singular: 'organisation',
    peopleHere: 'In this organisation',
    aroundTitle: 'Around the organisation.',
    aroundEyebrow: 'Organisation signals',
    messagesTitle: 'Organisation messages',
    yourSpace: 'Your organisation',
    askSpaceEyebrow: '{name} · Your organisation guide',
    nowEyebrow: 'This organisation',
    nowQuiet: 'Nothing in this organisation is waiting on you.',
    noSignals: 'Nothing new from the organisation yet.',
    holdingsDescription: 'Token balances and organisation assets.',
    greetingFreshB: '{name}, the organisation has been writing.',
    greetingTensionA: '{name}, tension is what this organisation is holding.',
    greetingQuietB: '{name}, the organisation is steady.',
  },
  ecosystem: {
    singular: 'ecosystem',
    peopleHere: 'In this ecosystem',
    aroundTitle: 'Around the ecosystem.',
    aroundEyebrow: 'Ecosystem signals',
    messagesTitle: 'Ecosystem messages',
    yourSpace: 'Your ecosystem',
    askSpaceEyebrow: '{name} · Your ecosystem guide',
    nowEyebrow: 'This ecosystem',
    nowQuiet: 'Nothing in this ecosystem is waiting on you.',
    noSignals: 'Nothing new from the ecosystem yet.',
    holdingsDescription: 'Token balances and ecosystem assets.',
    greetingFreshB: '{name}, the ecosystem has been writing.',
    greetingTensionA: '{name}, tension is what this ecosystem is holding.',
    greetingQuietB: '{name}, the ecosystem is steady.',
  },
};

/** French keeps articles and gender with each noun. */
const FR_PRESET: Record<Exclude<SpaceNounKind, 'other'>, PresetCopy> = {
  space: {
    singular: 'espace',
    peopleHere: 'Dans cet espace',
    aroundTitle: "Autour de l'espace.",
    aroundEyebrow: "Signaux de l'espace",
    messagesTitle: "Messages de l'espace",
    yourSpace: 'Votre espace',
    askSpaceEyebrow: "{name} · Votre guide d'espace",
    nowEyebrow: 'Cet espace',
    nowQuiet: "Rien dans cet espace n'attend de vous.",
    noSignals: "Rien de nouveau dans l'espace pour le moment.",
    holdingsDescription: "Soldes de jetons et actifs de l'espace.",
    greetingFreshB: "{name}, l'espace a écrit.",
    greetingTensionA: '{name}, la tension est ce que cet espace tient.',
    greetingQuietB: "{name}, l'espace est stable.",
  },
  community: {
    singular: 'communauté',
    peopleHere: 'Dans cette communauté',
    aroundTitle: 'Autour de la communauté.',
    aroundEyebrow: 'Signaux de la communauté',
    messagesTitle: 'Messages de la communauté',
    yourSpace: 'Votre communauté',
    askSpaceEyebrow: '{name} · Votre guide de communauté',
    nowEyebrow: 'Cette communauté',
    nowQuiet: "Rien dans cette communauté n'attend de vous.",
    noSignals: 'Rien de nouveau dans la communauté pour le moment.',
    holdingsDescription: 'Soldes de jetons et actifs de la communauté.',
    greetingFreshB: '{name}, la communauté a écrit.',
    greetingTensionA: '{name}, la tension est ce que cette communauté tient.',
    greetingQuietB: '{name}, la communauté est stable.',
  },
  organisation: {
    singular: 'organisation',
    peopleHere: 'Dans cette organisation',
    aroundTitle: "Autour de l'organisation.",
    aroundEyebrow: "Signaux de l'organisation",
    messagesTitle: "Messages de l'organisation",
    yourSpace: 'Votre organisation',
    askSpaceEyebrow: "{name} · Votre guide d'organisation",
    nowEyebrow: 'Cette organisation',
    nowQuiet: "Rien dans cette organisation n'attend de vous.",
    noSignals: "Rien de nouveau dans l'organisation pour le moment.",
    holdingsDescription: "Soldes de jetons et actifs de l'organisation.",
    greetingFreshB: "{name}, l'organisation a écrit.",
    greetingTensionA: '{name}, la tension est ce que cette organisation tient.',
    greetingQuietB: "{name}, l'organisation est stable.",
  },
  ecosystem: {
    singular: 'écosystème',
    peopleHere: 'Dans cet écosystème',
    aroundTitle: "Autour de l'écosystème.",
    aroundEyebrow: "Signaux de l'écosystème",
    messagesTitle: "Messages de l'écosystème",
    yourSpace: 'Votre écosystème',
    askSpaceEyebrow: "{name} · Votre guide d'écosystème",
    nowEyebrow: 'Cet écosystème',
    nowQuiet: "Rien dans cet écosystème n'attend de vous.",
    noSignals: "Rien de nouveau dans l'écosystème pour le moment.",
    holdingsDescription: "Soldes de jetons et actifs de l'écosystème.",
    greetingFreshB: "{name}, l'écosystème a écrit.",
    greetingTensionA: '{name}, la tension est ce que cet écosystème tient.',
    greetingQuietB: "{name}, l'écosystème est stable.",
  },
};

const PRESETS: Record<
  string,
  Record<Exclude<SpaceNounKind, 'other'>, PresetCopy>
> = {
  en: EN_PRESET,
  fr: FR_PRESET,
};

function startsWithVowelSound(word: string) {
  return /^[aeiouàâäéèêëïîôùûüœh]/i.test(word.trim());
}

function otherCopy(locale: string, word: string): PresetCopy {
  const w = word.trim() || 'space';
  if (locale === 'fr') {
    const el = startsWithVowelSound(w) ? "l'" : 'le ';
    const cet = startsWithVowelSound(w) ? 'cet' : 'ce';
    const de = startsWithVowelSound(w) ? "de l'" : 'du ';
    return {
      singular: w,
      peopleHere: `Dans ${cet} ${w}`,
      aroundTitle: `Autour ${de}${w}.`,
      aroundEyebrow: `Signaux ${de}${w}`,
      messagesTitle: `Messages ${de}${w}`,
      yourSpace: `Votre ${w}`,
      askSpaceEyebrow: `{name} · Votre guide ${de}${w}`,
      nowEyebrow: `${cet.charAt(0).toUpperCase()}${cet.slice(1)} ${w}`,
      nowQuiet: `Rien dans ${cet} ${w} n'attend de vous.`,
      noSignals: `Rien de nouveau dans ${el}${w} pour le moment.`,
      holdingsDescription: `Soldes de jetons et actifs ${de}${w}.`,
      greetingFreshB: `{name}, ${el}${w} a écrit.`,
      greetingTensionA: `{name}, la tension est ce que ${cet} ${w} tient.`,
      greetingQuietB: `{name}, ${el}${w} est stable.`,
    };
  }
  return {
    singular: w,
    peopleHere: `In this ${w}`,
    aroundTitle: `Around the ${w}.`,
    aroundEyebrow: `${w.charAt(0).toUpperCase()}${w.slice(1)} signals`,
    messagesTitle: `${w.charAt(0).toUpperCase()}${w.slice(1)} messages`,
    yourSpace: `Your ${w}`,
    askSpaceEyebrow: `{name} · Your ${w} guide`,
    nowEyebrow: `This ${w}`,
    nowQuiet: `Nothing in this ${w} is waiting on you.`,
    noSignals: `Nothing new from the ${w} yet.`,
    holdingsDescription: `Token balances and ${w} assets.`,
    greetingFreshB: `{name}, the ${w} has been writing.`,
    greetingTensionA: `{name}, tension is what this ${w} is holding.`,
    greetingQuietB: `{name}, the ${w} is steady.`,
  };
}

/**
 * In-space copy that follows the naming choice. Presets keep French articles.
 * Other uses the custom word; French defaults to masculine forms.
 */
export function resolveSpaceNounCopy(
  noun: SpaceNounInput | null | undefined,
  locale: string,
): SpaceNounCopy {
  const cleaned = sanitizeSpaceNoun(noun);
  const table = PRESETS[locale] ?? PRESETS.en!;
  if (cleaned.kind === 'other') {
    if (Object.keys(cleaned.custom).length === 0) {
      return table.space;
    }
    const word = resolveSpaceNounLabel(cleaned, locale, {
      space: table.space.singular,
      community: table.community.singular,
      organisation: table.organisation.singular,
      ecosystem: table.ecosystem.singular,
    });
    return otherCopy(locale, word);
  }
  return table[cleaned.kind];
}
