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

/** Dutch keeps the product words "space" and "community", like the message catalogue. */
const NL_PRESET: Record<Exclude<SpaceNounKind, 'other'>, PresetCopy> = {
  space: {
    singular: 'space',
    peopleHere: 'In deze space',
    aroundTitle: 'Rond de space.',
    aroundEyebrow: 'Signalen van de space',
    yourSpace: 'Jouw space',
    askSpaceEyebrow: '{name} · Je spacegids',
    nowEyebrow: 'Deze space',
    nowQuiet: 'In deze space wacht niets op je.',
    noSignals: 'Nog niets nieuws uit de space.',
    holdingsDescription: 'Tokensaldi en ruimte-assets.',
    greetingFreshB: '{name}, de space heeft geschreven.',
    greetingTensionA: '{name}, spanning is wat deze space draagt.',
    greetingQuietB: '{name}, de space is rustig.',
  },
  community: {
    singular: 'community',
    peopleHere: 'In deze community',
    aroundTitle: 'Rond de community.',
    aroundEyebrow: 'Signalen van de community',
    yourSpace: 'Jouw community',
    askSpaceEyebrow: '{name} · Je communitygids',
    nowEyebrow: 'Deze community',
    nowQuiet: 'In deze community wacht niets op je.',
    noSignals: 'Nog niets nieuws uit de community.',
    holdingsDescription: 'Tokensaldi en community-assets.',
    greetingFreshB: '{name}, de community heeft geschreven.',
    greetingTensionA: '{name}, spanning is wat deze community draagt.',
    greetingQuietB: '{name}, de community is rustig.',
  },
  organisation: {
    singular: 'organisatie',
    peopleHere: 'In deze organisatie',
    aroundTitle: 'Rond de organisatie.',
    aroundEyebrow: 'Signalen van de organisatie',
    yourSpace: 'Jouw organisatie',
    askSpaceEyebrow: '{name} · Je organisatiegids',
    nowEyebrow: 'Deze organisatie',
    nowQuiet: 'In deze organisatie wacht niets op je.',
    noSignals: 'Nog niets nieuws uit de organisatie.',
    holdingsDescription: 'Tokensaldi en organisatie-assets.',
    greetingFreshB: '{name}, de organisatie heeft geschreven.',
    greetingTensionA: '{name}, spanning is wat deze organisatie draagt.',
    greetingQuietB: '{name}, de organisatie is rustig.',
  },
  ecosystem: {
    singular: 'ecosysteem',
    peopleHere: 'In dit ecosysteem',
    aroundTitle: 'Rond het ecosysteem.',
    aroundEyebrow: 'Signalen van het ecosysteem',
    yourSpace: 'Jouw ecosysteem',
    askSpaceEyebrow: '{name} · Je ecosysteemgids',
    nowEyebrow: 'Dit ecosysteem',
    nowQuiet: 'In dit ecosysteem wacht niets op je.',
    noSignals: 'Nog niets nieuws uit het ecosysteem.',
    holdingsDescription: 'Tokensaldi en ecosysteem-assets.',
    greetingFreshB: '{name}, het ecosysteem heeft geschreven.',
    greetingTensionA: '{name}, spanning is wat dit ecosysteem draagt.',
    greetingQuietB: '{name}, het ecosysteem is rustig.',
  },
};

/** German keeps "Space" and "Community" as product words. */
const DE_PRESET: Record<Exclude<SpaceNounKind, 'other'>, PresetCopy> = {
  space: {
    singular: 'Space',
    peopleHere: 'In diesem Space',
    aroundTitle: 'Rund um den Space.',
    aroundEyebrow: 'Signale des Spaces',
    yourSpace: 'Dein Space',
    askSpaceEyebrow: '{name} · Dein Space-Guide',
    nowEyebrow: 'Dieser Space',
    nowQuiet: 'In diesem Space wartet nichts auf dich.',
    noSignals: 'Noch nichts Neues aus dem Space.',
    holdingsDescription: 'Token-Salden und Space-Assets.',
    greetingFreshB: '{name}, der Space hat geschrieben.',
    greetingTensionA: '{name}, Spannung hält dieser Space.',
    greetingQuietB: '{name}, der Space ist ruhig.',
  },
  community: {
    singular: 'Community',
    peopleHere: 'In dieser Community',
    aroundTitle: 'Rund um die Community.',
    aroundEyebrow: 'Signale der Community',
    yourSpace: 'Deine Community',
    askSpaceEyebrow: '{name} · Dein Community-Guide',
    nowEyebrow: 'Diese Community',
    nowQuiet: 'In dieser Community wartet nichts auf dich.',
    noSignals: 'Noch nichts Neues aus der Community.',
    holdingsDescription: 'Token-Salden und Community-Assets.',
    greetingFreshB: '{name}, die Community hat geschrieben.',
    greetingTensionA: '{name}, Spannung hält diese Community.',
    greetingQuietB: '{name}, die Community ist ruhig.',
  },
  organisation: {
    singular: 'Organisation',
    peopleHere: 'In dieser Organisation',
    aroundTitle: 'Rund um die Organisation.',
    aroundEyebrow: 'Signale der Organisation',
    yourSpace: 'Deine Organisation',
    askSpaceEyebrow: '{name} · Dein Organisations-Guide',
    nowEyebrow: 'Diese Organisation',
    nowQuiet: 'In dieser Organisation wartet nichts auf dich.',
    noSignals: 'Noch nichts Neues aus der Organisation.',
    holdingsDescription: 'Token-Salden und Organisations-Assets.',
    greetingFreshB: '{name}, die Organisation hat geschrieben.',
    greetingTensionA: '{name}, Spannung hält diese Organisation.',
    greetingQuietB: '{name}, die Organisation ist ruhig.',
  },
  ecosystem: {
    singular: 'Ökosystem',
    peopleHere: 'In diesem Ökosystem',
    aroundTitle: 'Rund um das Ökosystem.',
    aroundEyebrow: 'Signale des Ökosystems',
    yourSpace: 'Dein Ökosystem',
    askSpaceEyebrow: '{name} · Dein Ökosystem-Guide',
    nowEyebrow: 'Dieses Ökosystem',
    nowQuiet: 'In diesem Ökosystem wartet nichts auf dich.',
    noSignals: 'Noch nichts Neues aus dem Ökosystem.',
    holdingsDescription: 'Token-Salden und Ökosystem-Assets.',
    greetingFreshB: '{name}, das Ökosystem hat geschrieben.',
    greetingTensionA: '{name}, Spannung hält dieses Ökosystem.',
    greetingQuietB: '{name}, das Ökosystem ist ruhig.',
  },
};

const ES_PRESET: Record<Exclude<SpaceNounKind, 'other'>, PresetCopy> = {
  space: {
    singular: 'espacio',
    peopleHere: 'En este espacio',
    aroundTitle: 'Alrededor del espacio.',
    aroundEyebrow: 'Señales del espacio',
    yourSpace: 'Tu espacio',
    askSpaceEyebrow: '{name} · Tu guía del espacio',
    nowEyebrow: 'Este espacio',
    nowQuiet: 'Nada en este espacio está esperando por ti.',
    noSignals: 'Todavía no hay nada nuevo del espacio.',
    holdingsDescription: 'Saldos de tokens y activos del espacio.',
    greetingFreshB: '{name}, el espacio ha estado escribiendo.',
    greetingTensionA: '{name}, la tensión es lo que sostiene este espacio.',
    greetingQuietB: '{name}, el espacio está estable.',
  },
  community: {
    singular: 'comunidad',
    peopleHere: 'En esta comunidad',
    aroundTitle: 'Alrededor de la comunidad.',
    aroundEyebrow: 'Señales de la comunidad',
    yourSpace: 'Tu comunidad',
    askSpaceEyebrow: '{name} · Tu guía de la comunidad',
    nowEyebrow: 'Esta comunidad',
    nowQuiet: 'Nada en esta comunidad está esperando por ti.',
    noSignals: 'Todavía no hay nada nuevo de la comunidad.',
    holdingsDescription: 'Saldos de tokens y activos de la comunidad.',
    greetingFreshB: '{name}, la comunidad ha estado escribiendo.',
    greetingTensionA: '{name}, la tensión es lo que sostiene esta comunidad.',
    greetingQuietB: '{name}, la comunidad está estable.',
  },
  organisation: {
    singular: 'organización',
    peopleHere: 'En esta organización',
    aroundTitle: 'Alrededor de la organización.',
    aroundEyebrow: 'Señales de la organización',
    yourSpace: 'Tu organización',
    askSpaceEyebrow: '{name} · Tu guía de la organización',
    nowEyebrow: 'Esta organización',
    nowQuiet: 'Nada en esta organización está esperando por ti.',
    noSignals: 'Todavía no hay nada nuevo de la organización.',
    holdingsDescription: 'Saldos de tokens y activos de la organización.',
    greetingFreshB: '{name}, la organización ha estado escribiendo.',
    greetingTensionA:
      '{name}, la tensión es lo que sostiene esta organización.',
    greetingQuietB: '{name}, la organización está estable.',
  },
  ecosystem: {
    singular: 'ecosistema',
    peopleHere: 'En este ecosistema',
    aroundTitle: 'Alrededor del ecosistema.',
    aroundEyebrow: 'Señales del ecosistema',
    yourSpace: 'Tu ecosistema',
    askSpaceEyebrow: '{name} · Tu guía del ecosistema',
    nowEyebrow: 'Este ecosistema',
    nowQuiet: 'Nada en este ecosistema está esperando por ti.',
    noSignals: 'Todavía no hay nada nuevo del ecosistema.',
    holdingsDescription: 'Saldos de tokens y activos del ecosistema.',
    greetingFreshB: '{name}, el ecosistema ha estado escribiendo.',
    greetingTensionA: '{name}, la tensión es lo que sostiene este ecosistema.',
    greetingQuietB: '{name}, el ecosistema está estable.',
  },
};

const PT_PRESET: Record<Exclude<SpaceNounKind, 'other'>, PresetCopy> = {
  space: {
    singular: 'espaço',
    peopleHere: 'Neste espaço',
    aroundTitle: 'À volta do espaço.',
    aroundEyebrow: 'Sinais do espaço',
    yourSpace: 'O teu espaço',
    askSpaceEyebrow: '{name} · O teu guia do espaço',
    nowEyebrow: 'Este espaço',
    nowQuiet: 'Nada neste espaço está à sua espera.',
    noSignals: 'Ainda não há novidades do espaço.',
    holdingsDescription: 'Saldos de tokens e ativos do espaço.',
    greetingFreshB: '{name}, o espaço tem escrito.',
    greetingTensionA: '{name}, a tensão é o que este espaço carrega.',
    greetingQuietB: '{name}, o espaço está estável.',
  },
  community: {
    singular: 'comunidade',
    peopleHere: 'Nesta comunidade',
    aroundTitle: 'À volta da comunidade.',
    aroundEyebrow: 'Sinais da comunidade',
    yourSpace: 'A tua comunidade',
    askSpaceEyebrow: '{name} · O teu guia da comunidade',
    nowEyebrow: 'Esta comunidade',
    nowQuiet: 'Nada nesta comunidade está à sua espera.',
    noSignals: 'Ainda não há novidades da comunidade.',
    holdingsDescription: 'Saldos de tokens e ativos da comunidade.',
    greetingFreshB: '{name}, a comunidade tem escrito.',
    greetingTensionA: '{name}, a tensão é o que esta comunidade carrega.',
    greetingQuietB: '{name}, a comunidade está estável.',
  },
  organisation: {
    singular: 'organização',
    peopleHere: 'Nesta organização',
    aroundTitle: 'À volta da organização.',
    aroundEyebrow: 'Sinais da organização',
    yourSpace: 'A tua organização',
    askSpaceEyebrow: '{name} · O teu guia da organização',
    nowEyebrow: 'Esta organização',
    nowQuiet: 'Nada nesta organização está à sua espera.',
    noSignals: 'Ainda não há novidades da organização.',
    holdingsDescription: 'Saldos de tokens e ativos da organização.',
    greetingFreshB: '{name}, a organização tem escrito.',
    greetingTensionA: '{name}, a tensão é o que esta organização carrega.',
    greetingQuietB: '{name}, a organização está estável.',
  },
  ecosystem: {
    singular: 'ecossistema',
    peopleHere: 'Neste ecossistema',
    aroundTitle: 'À volta do ecossistema.',
    aroundEyebrow: 'Sinais do ecossistema',
    yourSpace: 'O teu ecossistema',
    askSpaceEyebrow: '{name} · O teu guia do ecossistema',
    nowEyebrow: 'Este ecossistema',
    nowQuiet: 'Nada neste ecossistema está à sua espera.',
    noSignals: 'Ainda não há novidades do ecossistema.',
    holdingsDescription: 'Saldos de tokens e ativos do ecossistema.',
    greetingFreshB: '{name}, o ecossistema tem escrito.',
    greetingTensionA: '{name}, a tensão é o que este ecossistema carrega.',
    greetingQuietB: '{name}, o ecossistema está estável.',
  },
};

/** Norwegian keeps "space" and "community" as product words. */
const NO_PRESET: Record<Exclude<SpaceNounKind, 'other'>, PresetCopy> = {
  space: {
    singular: 'space',
    peopleHere: 'I dette space',
    aroundTitle: 'Rundt i spacet.',
    aroundEyebrow: 'Signaler fra spacet',
    yourSpace: 'Ditt space',
    askSpaceEyebrow: '{name} · Din space-guide',
    nowEyebrow: 'Dette space',
    nowQuiet: 'Ingenting i dette space venter på deg.',
    noSignals: 'Ingenting nytt fra spacet ennå.',
    holdingsDescription: 'Tokensaldoer og rom-aktiva.',
    greetingFreshB: '{name}, rommet har skrevet.',
    greetingTensionA: '{name}, spenning er det dette rommet bærer.',
    greetingQuietB: '{name}, rommet er rolig.',
  },
  community: {
    singular: 'community',
    peopleHere: 'I dette community',
    aroundTitle: 'Rundt i communityet.',
    aroundEyebrow: 'Signaler fra communityet',
    yourSpace: 'Ditt community',
    askSpaceEyebrow: '{name} · Din community-guide',
    nowEyebrow: 'Dette community',
    nowQuiet: 'Ingenting i dette community venter på deg.',
    noSignals: 'Ingenting nytt fra communityet ennå.',
    holdingsDescription: 'Tokensaldoer og community-aktiva.',
    greetingFreshB: '{name}, communityet har skrevet.',
    greetingTensionA: '{name}, spenning er det dette communityet bærer.',
    greetingQuietB: '{name}, communityet er rolig.',
  },
  organisation: {
    singular: 'organisasjon',
    peopleHere: 'I denne organisasjonen',
    aroundTitle: 'Rundt i organisasjonen.',
    aroundEyebrow: 'Signaler fra organisasjonen',
    yourSpace: 'Din organisasjon',
    askSpaceEyebrow: '{name} · Din organisasjonsguide',
    nowEyebrow: 'Denne organisasjonen',
    nowQuiet: 'Ingenting i denne organisasjonen venter på deg.',
    noSignals: 'Ingenting nytt fra organisasjonen ennå.',
    holdingsDescription: 'Tokensaldoer og organisasjonsaktiva.',
    greetingFreshB: '{name}, organisasjonen har skrevet.',
    greetingTensionA: '{name}, spenning er det denne organisasjonen bærer.',
    greetingQuietB: '{name}, organisasjonen er rolig.',
  },
  ecosystem: {
    singular: 'økosystem',
    peopleHere: 'I dette økosystemet',
    aroundTitle: 'Rundt i økosystemet.',
    aroundEyebrow: 'Signaler fra økosystemet',
    yourSpace: 'Ditt økosystem',
    askSpaceEyebrow: '{name} · Din økosystem-guide',
    nowEyebrow: 'Dette økosystemet',
    nowQuiet: 'Ingenting i dette økosystemet venter på deg.',
    noSignals: 'Ingenting nytt fra økosystemet ennå.',
    holdingsDescription: 'Tokensaldoer og økosystem-aktiva.',
    greetingFreshB: '{name}, økosystemet har skrevet.',
    greetingTensionA: '{name}, spenning er det dette økosystemet bærer.',
    greetingQuietB: '{name}, økosystemet er rolig.',
  },
};

const MK_PRESET: Record<Exclude<SpaceNounKind, 'other'>, PresetCopy> = {
  space: {
    singular: 'простор',
    peopleHere: 'Во овој простор',
    aroundTitle: 'Околу просторот.',
    aroundEyebrow: 'Сигнали на просторот',
    yourSpace: 'Твојот простор',
    askSpaceEyebrow: '{name} · Водичот на просторот',
    nowEyebrow: 'Овој простор',
    nowQuiet: 'Ништо во овој простор не те чека.',
    noSignals: 'Сè уште нема ништо ново од просторот.',
    holdingsDescription: 'Салда на токени и средства на просторот.',
    greetingFreshB: '{name}, просторот пишуваше.',
    greetingTensionA: '{name}, напнатоста е тоа што овој простор го носи.',
    greetingQuietB: '{name}, просторот е мирен.',
  },
  community: {
    singular: 'заедница',
    peopleHere: 'Во оваа заедница',
    aroundTitle: 'Околу заедницата.',
    aroundEyebrow: 'Сигнали на заедницата',
    yourSpace: 'Твојата заедница',
    askSpaceEyebrow: '{name} · Водичот на заедницата',
    nowEyebrow: 'Оваа заедница',
    nowQuiet: 'Ништо во оваа заедница не те чека.',
    noSignals: 'Сè уште нема ништо ново од заедницата.',
    holdingsDescription: 'Салда на токени и средства на заедницата.',
    greetingFreshB: '{name}, заедницата пишуваше.',
    greetingTensionA: '{name}, напнатоста е тоа што оваа заедница ја носи.',
    greetingQuietB: '{name}, заедницата е мирна.',
  },
  organisation: {
    singular: 'организација',
    peopleHere: 'Во оваа организација',
    aroundTitle: 'Околу организацијата.',
    aroundEyebrow: 'Сигнали на организацијата',
    yourSpace: 'Твојата организација',
    askSpaceEyebrow: '{name} · Водичот на организацијата',
    nowEyebrow: 'Оваа организација',
    nowQuiet: 'Ништо во оваа организација не те чека.',
    noSignals: 'Сè уште нема ништо ново од организацијата.',
    holdingsDescription: 'Салда на токени и средства на организацијата.',
    greetingFreshB: '{name}, организацијата пишуваше.',
    greetingTensionA: '{name}, напнатоста е тоа што оваа организација ја носи.',
    greetingQuietB: '{name}, организацијата е мирна.',
  },
  ecosystem: {
    singular: 'екосистем',
    peopleHere: 'Во овој екосистем',
    aroundTitle: 'Околу екосистемот.',
    aroundEyebrow: 'Сигнали на екосистемот',
    yourSpace: 'Твојот екосистем',
    askSpaceEyebrow: '{name} · Водичот на екосистемот',
    nowEyebrow: 'Овој екосистем',
    nowQuiet: 'Ништо во овој екосистем не те чека.',
    noSignals: 'Сè уште нема ништо ново од екосистемот.',
    holdingsDescription: 'Салда на токени и средства на екосистемот.',
    greetingFreshB: '{name}, екосистемот пишуваше.',
    greetingTensionA: '{name}, напнатоста е тоа што овој екосистем го носи.',
    greetingQuietB: '{name}, екосистемот е мирен.',
  },
};

const PRESETS: Record<
  string,
  Record<Exclude<SpaceNounKind, 'other'>, PresetCopy>
> = {
  en: EN_PRESET,
  fr: FR_PRESET,
  nl: NL_PRESET,
  de: DE_PRESET,
  es: ES_PRESET,
  pt: PT_PRESET,
  no: NO_PRESET,
  mk: MK_PRESET,
};

function startsWithVowelSound(word: string) {
  return /^[aeiouàâäéèêëïîôùûüœh]/i.test(word.trim());
}

function englishOther(w: string): PresetCopy {
  return {
    singular: w,
    peopleHere: `In this ${w}`,
    aroundTitle: `Around the ${w}.`,
    aroundEyebrow: `${w.charAt(0).toUpperCase()}${w.slice(1)} signals`,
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

/** Custom word inside each language. French and the others default to a common gender. */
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
  if (locale === 'nl') {
    return {
      singular: w,
      peopleHere: `In deze ${w}`,
      aroundTitle: `Rond de ${w}.`,
      aroundEyebrow: `Signalen van de ${w}`,
      yourSpace: `Jouw ${w}`,
      askSpaceEyebrow: `{name} · Je ${w}-gids`,
      nowEyebrow: `Deze ${w}`,
      nowQuiet: `In deze ${w} wacht niets op je.`,
      noSignals: `Nog niets nieuws uit de ${w}.`,
      holdingsDescription: `Tokensaldi en ${w}-assets.`,
      greetingFreshB: `{name}, de ${w} heeft geschreven.`,
      greetingTensionA: `{name}, spanning is wat deze ${w} draagt.`,
      greetingQuietB: `{name}, de ${w} is rustig.`,
    };
  }
  if (locale === 'de') {
    return {
      singular: w,
      peopleHere: `In diesem ${w}`,
      aroundTitle: `Rund um den ${w}.`,
      aroundEyebrow: `Signale des ${w}`,
      yourSpace: `Dein ${w}`,
      askSpaceEyebrow: `{name} · Dein ${w}-Guide`,
      nowEyebrow: `Dieser ${w}`,
      nowQuiet: `In diesem ${w} wartet nichts auf dich.`,
      noSignals: `Noch nichts Neues aus dem ${w}.`,
      holdingsDescription: `Token-Salden und ${w}-Assets.`,
      greetingFreshB: `{name}, der ${w} hat geschrieben.`,
      greetingTensionA: `{name}, Spannung hält dieser ${w}.`,
      greetingQuietB: `{name}, der ${w} ist ruhig.`,
    };
  }
  if (locale === 'es') {
    return {
      singular: w,
      peopleHere: `En este ${w}`,
      aroundTitle: `Alrededor del ${w}.`,
      aroundEyebrow: `Señales del ${w}`,
      yourSpace: `Tu ${w}`,
      askSpaceEyebrow: `{name} · Tu guía del ${w}`,
      nowEyebrow: `Este ${w}`,
      nowQuiet: `Nada en este ${w} está esperando por ti.`,
      noSignals: `Todavía no hay nada nuevo del ${w}.`,
      holdingsDescription: `Saldos de tokens y activos del ${w}.`,
      greetingFreshB: `{name}, el ${w} ha estado escribiendo.`,
      greetingTensionA: `{name}, la tensión es lo que sostiene este ${w}.`,
      greetingQuietB: `{name}, el ${w} está estable.`,
    };
  }
  if (locale === 'pt') {
    return {
      singular: w,
      peopleHere: `Neste ${w}`,
      aroundTitle: `À volta do ${w}.`,
      aroundEyebrow: `Sinais do ${w}`,
      yourSpace: `O teu ${w}`,
      askSpaceEyebrow: `{name} · O teu guia do ${w}`,
      nowEyebrow: `Este ${w}`,
      nowQuiet: `Nada neste ${w} está à sua espera.`,
      noSignals: `Ainda não há novidades do ${w}.`,
      holdingsDescription: `Saldos de tokens e ativos do ${w}.`,
      greetingFreshB: `{name}, o ${w} tem escrito.`,
      greetingTensionA: `{name}, a tensão é o que este ${w} carrega.`,
      greetingQuietB: `{name}, o ${w} está estável.`,
    };
  }
  if (locale === 'no') {
    return {
      singular: w,
      peopleHere: `I dette ${w}`,
      aroundTitle: `Rundt i ${w}.`,
      aroundEyebrow: `Signaler fra ${w}`,
      yourSpace: `Ditt ${w}`,
      askSpaceEyebrow: `{name} · Din ${w}-guide`,
      nowEyebrow: `Dette ${w}`,
      nowQuiet: `Ingenting i dette ${w} venter på deg.`,
      noSignals: `Ingenting nytt fra ${w} ennå.`,
      holdingsDescription: `Tokensaldoer og ${w}-aktiva.`,
      greetingFreshB: `{name}, ${w} har skrevet.`,
      greetingTensionA: `{name}, spenning er det dette ${w} bærer.`,
      greetingQuietB: `{name}, ${w} er rolig.`,
    };
  }
  if (locale === 'mk') {
    return {
      singular: w,
      peopleHere: `Во овој ${w}`,
      aroundTitle: `Околу ${w}.`,
      aroundEyebrow: `Сигнали на ${w}`,
      yourSpace: `Твојот ${w}`,
      askSpaceEyebrow: `{name} · Водичот на ${w}`,
      nowEyebrow: `Овој ${w}`,
      nowQuiet: `Ништо во овој ${w} не те чека.`,
      noSignals: `Сè уште нема ништо ново од ${w}.`,
      holdingsDescription: `Салда на токени и средства на ${w}.`,
      greetingFreshB: `{name}, ${w} пишуваше.`,
      greetingTensionA: `{name}, напнатоста е тоа што овој ${w} го носи.`,
      greetingQuietB: `{name}, ${w} е мирен.`,
    };
  }
  return englishOther(w);
}

/**
 * In-space copy that follows the naming choice. Each locale has a preset.
 * Other wraps the custom word. French defaults to masculine forms.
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

const OVERVIEW_TITLE: Record<
  string,
  Record<Exclude<SpaceNounKind, 'other'>, string>
> = {
  en: {
    space: 'Space overview',
    community: 'Community overview',
    organisation: 'Organisation overview',
    ecosystem: 'Ecosystem overview',
  },
  fr: {
    space: "Aperçu de l'espace",
    community: 'Aperçu de la communauté',
    organisation: "Aperçu de l'organisation",
    ecosystem: "Aperçu de l'écosystème",
  },
  nl: {
    space: 'Space-overzicht',
    community: 'Community-overzicht',
    organisation: 'Organisatie-overzicht',
    ecosystem: 'Ecosysteem-overzicht',
  },
  de: {
    space: 'Space-Übersicht',
    community: 'Community-Übersicht',
    organisation: 'Organisation-Übersicht',
    ecosystem: 'Ökosystem-Übersicht',
  },
  es: {
    space: 'Resumen del espacio',
    community: 'Resumen de la comunidad',
    organisation: 'Resumen de la organización',
    ecosystem: 'Resumen del ecosistema',
  },
  pt: {
    space: 'Visão geral do espaço',
    community: 'Visão geral da comunidade',
    organisation: 'Visão geral da organização',
    ecosystem: 'Visão geral do ecossistema',
  },
  no: {
    space: 'Space-oversikt',
    community: 'Community-oversikt',
    organisation: 'Organisasjon-oversikt',
    ecosystem: 'Økosystem-oversikt',
  },
  mk: {
    space: 'Преглед на просторот',
    community: 'Преглед на заедницата',
    organisation: 'Преглед на организацијата',
    ecosystem: 'Преглед на екосистемот',
  },
};

function titleCaseWord(word: string): string {
  const trimmed = word.trim();
  if (!trimmed) return trimmed;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function otherOverviewTitle(locale: string, word: string): string {
  const w = word.trim();
  const titled = titleCaseWord(w);
  // Custom words have no grammatical gender, so these avoid du/del/do.
  if (locale === 'fr') return `Aperçu : ${titled}`;
  if (locale === 'nl') return `${titled}-overzicht`;
  if (locale === 'de') return `${titled}-Übersicht`;
  if (locale === 'es') return `Resumen: ${titled}`;
  if (locale === 'pt') return `Visão geral: ${titled}`;
  if (locale === 'no') return `${titled}-oversikt`;
  if (locale === 'mk') return `Преглед на ${w}`;
  return `${titled} overview`;
}

/** Page heading for the overview screen. Follows the naming choice. */
export function resolveSpaceOverviewTitle(
  noun: SpaceNounInput | null | undefined,
  locale: string,
): string {
  const cleaned = sanitizeSpaceNoun(noun);
  const titles = OVERVIEW_TITLE[locale] ?? OVERVIEW_TITLE.en!;
  if (cleaned.kind !== 'other') return titles[cleaned.kind];
  if (Object.keys(cleaned.custom).length === 0) return titles.space;
  const table = PRESETS[locale] ?? PRESETS.en!;
  const word = resolveSpaceNounLabel(cleaned, locale, {
    space: table.space.singular,
    community: table.community.singular,
    organisation: table.organisation.singular,
    ecosystem: table.ecosystem.singular,
  });
  return otherOverviewTitle(locale, word);
}
