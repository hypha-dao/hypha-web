export type EnergySpaceNounLayout = {
  noun?: {
    kind?: string | null;
    custom?: Record<string, string> | null;
  } | null;
} | null;

const PRESETS = ['space', 'community', 'organisation', 'ecosystem'] as const;

type PresetNoun = (typeof PRESETS)[number];

export type EnergyNounLabels = Record<PresetNoun, string>;

const isPreset = (kind: string): kind is PresetNoun =>
  (PRESETS as readonly string[]).includes(kind);

/**
 * The word this space chose in settings. A blank Other falls back to Space.
 */
export function energySpaceNoun(
  screenLayout: EnergySpaceNounLayout | undefined,
  locale: string,
  labels: EnergyNounLabels,
): string {
  const noun = screenLayout?.noun;
  const kind = noun?.kind?.trim() ?? '';
  if (kind === 'other') {
    const custom = noun?.custom;
    const local = custom?.[locale]?.trim();
    if (local) return local;
    if (custom) {
      for (const value of Object.values(custom)) {
        const text = value?.trim();
        if (text) return text;
      }
    }
    return labels.space;
  }
  if (isPreset(kind)) return labels[kind];
  return labels.space;
}
