/** Same locales as the app. Custom screen/noun labels are stored per locale. */
export const SPACE_SCREEN_LABEL_LOCALES = [
  'en',
  'pt',
  'es',
  'fr',
  'de',
  'mk',
  'nl',
  'no',
] as const;

export type SpaceScreenLabelLocale =
  (typeof SPACE_SCREEN_LABEL_LOCALES)[number];

export function isSpaceScreenLabelLocale(
  value: string,
): value is SpaceScreenLabelLocale {
  return (SPACE_SCREEN_LABEL_LOCALES as readonly string[]).includes(value);
}
