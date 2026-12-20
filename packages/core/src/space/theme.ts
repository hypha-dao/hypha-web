/**
 * A space theme is colours, button shape, and optional brand extras.
 * Hypha keeps sampling its accent from images.
 * Energy and brand themes replace that sampling.
 */

export const SPACE_THEME_TEMPLATES = ['hypha', 'energy', 'brand'] as const;
export const SPACE_BUTTON_SHAPES = ['square', 'soft', 'pill'] as const;
export const SPACE_CARD_SHAPES = ['square', 'soft'] as const;
export const SPACE_LABEL_CASES = ['upper', 'sentence'] as const;

export type SpaceThemeTemplate = (typeof SPACE_THEME_TEMPLATES)[number];
export type SpaceButtonShape = (typeof SPACE_BUTTON_SHAPES)[number];
export type SpaceCardShape = (typeof SPACE_CARD_SHAPES)[number];
export type SpaceLabelCase = (typeof SPACE_LABEL_CASES)[number];

export type SpaceTheme = {
  template: SpaceThemeTemplate;
  accent?: string;
  accentDeep?: string;
  paper?: string;
  ink?: string;
  button: SpaceButtonShape;
  /** Brand heading face. Omitted keeps Hypha titles. */
  fontHeading?: string;
  /** Brand body and label face. Omitted keeps Hypha text. */
  fontBody?: string;
  /** Soft cards are 16 px. Omitted keeps square cards. */
  card?: SpaceCardShape;
  /** Sentence case drops the Hypha uppercase labels. */
  labelCase?: SpaceLabelCase;
  /** Dark-mode page. Omitted swaps light paper and ink in dark mode. */
  paperDark?: string;
  /** Dark-mode text. Omitted swaps light paper and ink. */
  inkDark?: string;
  /** Second stop of a primary-button gradient. Omitted keeps a solid fill. */
  accentEnd?: string;
  /** Selected navigation. Omitted tints selection with the accent. */
  selection?: string;
  /** Dark-mode selected navigation. Omitted uses selection. */
  selectionDark?: string;
  /** Light-mode card and panel. Omitted keeps the light page. */
  panel?: string;
  /** Dark-mode card and panel. Omitted lifts the dark page. */
  panelDark?: string;
  /** Light-mode line. Omitted mixes the light ink. */
  line?: string;
  /** Dark-mode line. Omitted mixes the dark text. */
  lineDark?: string;
  /** Light-mode muted text. Omitted mixes the light ink. */
  muted?: string;
  /** Dark-mode muted text. Omitted mixes the dark text. */
  mutedDark?: string;
  /** Light-mode input and search. Omitted keeps the light page. */
  input?: string;
  /** Dark-mode input and search. Omitted keeps the dark page. */
  inputDark?: string;
  /** Light-mode raised control. Omitted keeps the light panel. */
  raised?: string;
  /** Dark-mode raised control. Omitted lifts the dark panel. */
  raisedDark?: string;
  /** Light-mode selected toggle. Omitted tints the light selection. */
  toggle?: string;
  /** Dark-mode selected toggle. Omitted tints the dark selection. */
  toggleDark?: string;
  /** Set when contrast adjustment changed a brand colour. */
  note?: string;
};

/** Colours a fixed theme paints. Hypha does not use this. */
export type SpaceThemePaint = {
  accent: string;
  accentDeep: string;
  paper: string;
  ink: string;
  button: SpaceButtonShape;
  fontHeading?: string;
  fontBody?: string;
  card?: SpaceCardShape;
  labelCase?: SpaceLabelCase;
  paperDark?: string;
  inkDark?: string;
  accentEnd?: string;
  selection?: string;
  selectionDark?: string;
  panel?: string;
  panelDark?: string;
  line?: string;
  lineDark?: string;
  muted?: string;
  mutedDark?: string;
  input?: string;
  inputDark?: string;
  raised?: string;
  raisedDark?: string;
  toggle?: string;
  toggleDark?: string;
  /** Carries template identity so Energy fonts are not inferred from colours. */
  template: 'energy' | 'brand';
};

const BRAND_SURFACE_KEYS = [
  'selectionDark',
  'panel',
  'panelDark',
  'line',
  'lineDark',
  'muted',
  'mutedDark',
  'input',
  'inputDark',
  'raised',
  'raisedDark',
  'toggle',
  'toggleDark',
] as const;

type BrandSurfaceKey = (typeof BRAND_SURFACE_KEYS)[number];

export const HYPHA_SAVED_THEME: SpaceTheme = {
  template: 'hypha',
  button: 'square',
};

/** Hypha Energy Hub tokens: --hypha, --hypha-deep, --bone, --forest. */
export const ENERGY_SPACE_THEME: SpaceTheme = {
  template: 'energy',
  accent: '#6ccb3f',
  accentDeep: '#3d7821',
  paper: '#f4f1e8',
  ink: '#0b1410',
  button: 'square',
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const CONTRAST_MIN = 4.5;
/** Call screens keep white labels on the ink canvas. */
const CALL_CANVAS_TEXT = '#ffffff';

export function isHexColor(value: string): boolean {
  return HEX.test(value);
}

function channel(hex: string, start: number): number {
  return parseInt(hex.slice(start, start + 2), 16);
}

function rgb(hex: string): [number, number, number] {
  return [channel(hex, 1), channel(hex, 3), channel(hex, 5)];
}

function toHex(r: number, g: number, b: number): string {
  const part = (n: number) =>
    Math.min(255, Math.max(0, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`;
}

function linear(channelValue: number): number {
  const s = channelValue / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function contrastRatio(a: string, b: string): number {
  const [ar, ag, ab] = rgb(a);
  const [br, bg, bb] = rgb(b);
  const l1 = 0.2126 * linear(ar) + 0.7152 * linear(ag) + 0.0722 * linear(ab);
  const l2 = 0.2126 * linear(br) + 0.7152 * linear(bg) + 0.0722 * linear(bb);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function rgbToHsl(
  r: number,
  g: number,
  b: number,
): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h / 6, s, l };
}

function hueToRgb(p: number, q: number, t: number): number {
  let next = t;
  if (next < 0) next += 1;
  if (next > 1) next -= 1;
  if (next < 1 / 6) return p + (q - p) * 6 * next;
  if (next < 1 / 2) return q;
  if (next < 2 / 3) return p + (q - p) * (2 / 3 - next) * 6;
  return p;
}

function hslToHex(h: number, s: number, l: number): string {
  if (s === 0) {
    const v = l * 255;
    return toHex(v, v, v);
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return toHex(
    hueToRgb(p, q, h + 1 / 3) * 255,
    hueToRgb(p, q, h) * 255,
    hueToRgb(p, q, h - 1 / 3) * 255,
  );
}

function withLightness(hex: string, lightness: number): string {
  const [r, g, b] = rgb(hex);
  const { h, s } = rgbToHsl(r, g, b);
  return hslToHex(h, s, Math.min(0.92, Math.max(0.08, lightness)));
}

/**
 * Move lightness until `hex` clears 4.5:1 against `against`, keeping the hue.
 * Returns null when no stop in range is readable.
 */
function fitAgainst(hex: string, against: string): string | null {
  if (contrastRatio(hex, against) >= CONTRAST_MIN) return hex;
  const [r, g, b] = rgb(hex);
  const { l } = rgbToHsl(r, g, b);
  const directions = l >= 0.5 ? [-1, 1] : [1, -1];
  for (const direction of directions) {
    for (let step = 1; step <= 42; step += 1) {
      const next = withLightness(hex, l + direction * step * 0.02);
      if (contrastRatio(next, against) >= CONTRAST_MIN) return next;
    }
  }
  return null;
}

/** A slightly shifted solid fill that still clears 4.5:1 against the label. */
export function accentHoverFill(accent: string, ink: string): string {
  const [r, g, b] = rgb(accent);
  const { l } = rgbToHsl(r, g, b);
  const direction = l >= 0.5 ? -1 : 1;
  for (let step = 1; step <= 6; step += 1) {
    const next = withLightness(accent, l + direction * step * 0.03);
    if (contrastRatio(next, ink) >= CONTRAST_MIN) return next;
  }
  return accent;
}

function optionalHex(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return isHexColor(trimmed) ? trimmed.toLowerCase() : undefined;
}

function mixHex(a: string, b: string, amount: number): string {
  const from = rgb(a);
  const to = rgb(b);
  return toHex(
    from[0] + (to[0] - from[0]) * amount,
    from[1] + (to[1] - from[1]) * amount,
    from[2] + (to[2] - from[2]) * amount,
  );
}

/** True when every sampled stop of a two-stop fill stays readable on `ink`. */
export function gradientLabelReadable(
  start: string,
  end: string,
  ink: string,
): boolean {
  for (let step = 0; step <= 8; step += 1) {
    if (contrastRatio(mixHex(start, end, step / 8), ink) < CONTRAST_MIN) {
      return false;
    }
  }
  return true;
}

/** Accent text on a custom dark page. Falls back to the dark ink when needed. */
export function darkAccentText(
  accent: string,
  paperDark: string,
  fallback: string,
): string {
  if (contrastRatio(accent, paperDark) >= CONTRAST_MIN) return accent;
  const fitted = fitAgainst(accent, paperDark);
  if (fitted && contrastRatio(fitted, paperDark) >= CONTRAST_MIN) return fitted;
  return fallback;
}

const FONT_NAME = /^[A-Za-z][A-Za-z0-9]+(?: [A-Za-z0-9]+)*$/;

/** Faces already loaded with the app. Other brand faces come from Google Fonts. */
const LOCAL_BRAND_FONTS: Record<string, string> = {
  manrope: 'var(--font-body)',
  sora: 'var(--font-heading)',
  'ibm plex mono': 'var(--font-code-face)',
  'hanken grotesk': 'var(--font-hanken)',
  'space mono': 'var(--font-space-mono)',
};

export function optionalFontName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (trimmed.length > 40 || !FONT_NAME.test(trimmed)) return undefined;
  return trimmed;
}

export function brandFontStack(name: string): string {
  const local = LOCAL_BRAND_FONTS[name.toLowerCase()];
  if (local) return `${local}, ui-sans-serif, system-ui, sans-serif`;
  return `"${name}", ui-sans-serif, system-ui, sans-serif`;
}

export function brandGoogleFontsHref(
  heading?: string,
  body?: string,
): string | null {
  const names = [heading, body]
    .map((name) => optionalFontName(name))
    .filter((name): name is string => Boolean(name))
    .filter((name) => !LOCAL_BRAND_FONTS[name.toLowerCase()]);
  const unique = [...new Set(names)];
  if (unique.length === 0) return null;
  const families = unique
    .map(
      (name) =>
        `family=${encodeURIComponent(name).replace(
          /%20/g,
          '+',
        )}:wght@400;500;600;700`,
    )
    .join('&');
  return `https://fonts.googleapis.com/css2?${families}&display=swap`;
}

export function parseSpaceTheme(value: unknown): SpaceTheme | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (
    record.template !== 'hypha' &&
    record.template !== 'energy' &&
    record.template !== 'brand'
  ) {
    return null;
  }
  if (
    record.button !== 'square' &&
    record.button !== 'soft' &&
    record.button !== 'pill'
  ) {
    return null;
  }
  const note =
    typeof record.note === 'string' && record.note.trim()
      ? record.note.trim().slice(0, 200)
      : undefined;
  return {
    template: record.template,
    button: record.button,
    accent: optionalHex(record.accent),
    accentDeep: optionalHex(record.accentDeep),
    paper: optionalHex(record.paper),
    ink: optionalHex(record.ink),
    fontHeading: optionalFontName(record.fontHeading),
    fontBody: optionalFontName(record.fontBody),
    card: optionalCardShape(record.card),
    labelCase: optionalLabelCase(record.labelCase),
    paperDark: optionalHex(record.paperDark),
    inkDark: optionalHex(record.inkDark),
    accentEnd: optionalHex(record.accentEnd),
    selection: optionalHex(record.selection),
    ...(record.template === 'brand' ? brandSurfacesFrom(record) : {}),
    note,
  };
}

function brandSurfacesFrom(
  record: Record<string, unknown>,
): Partial<Pick<SpaceTheme, BrandSurfaceKey>> {
  const surfaces: Partial<Pick<SpaceTheme, BrandSurfaceKey>> = {};
  for (const key of BRAND_SURFACE_KEYS) {
    const colour = optionalHex(record[key]);
    if (colour) surfaces[key] = colour;
  }
  return surfaces;
}

function optionalCardShape(value: unknown): SpaceCardShape | undefined {
  if (typeof value === 'number' && value >= 12) return 'soft';
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().toLowerCase();
  if (
    trimmed === 'soft' ||
    trimmed === 'rounded' ||
    trimmed === '16' ||
    trimmed === '16px'
  ) {
    return 'soft';
  }
  if (trimmed === 'square' || trimmed === '0' || trimmed === '0px') {
    return 'square';
  }
  return undefined;
}

function optionalLabelCase(value: unknown): SpaceLabelCase | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
  if (trimmed === 'sentence' || trimmed === 'sentencecase') return 'sentence';
  if (trimmed === 'upper' || trimmed === 'uppercase') return 'upper';
  return undefined;
}

function brandPaintExtras(
  theme: SpaceTheme,
): Pick<
  SpaceThemePaint,
  | 'fontHeading'
  | 'fontBody'
  | 'card'
  | 'labelCase'
  | 'paperDark'
  | 'inkDark'
  | 'accentEnd'
  | 'selection'
  | BrandSurfaceKey
> {
  if (theme.template !== 'brand') return {};
  return {
    ...(theme.fontHeading ? { fontHeading: theme.fontHeading } : {}),
    ...(theme.fontBody ? { fontBody: theme.fontBody } : {}),
    ...(theme.card === 'soft' ? { card: 'soft' as const } : {}),
    ...(theme.labelCase === 'sentence'
      ? { labelCase: 'sentence' as const }
      : {}),
    ...(theme.paperDark ? { paperDark: theme.paperDark } : {}),
    ...(theme.inkDark ? { inkDark: theme.inkDark } : {}),
    ...(theme.accentEnd ? { accentEnd: theme.accentEnd } : {}),
    ...(theme.selection ? { selection: theme.selection } : {}),
    ...brandSurfacesFrom(theme as unknown as Record<string, unknown>),
  };
}

function paintFromTheme(theme: SpaceTheme): SpaceThemePaint | null {
  if (!theme.accent || !theme.accentDeep || !theme.paper || !theme.ink) {
    return null;
  }
  return {
    accent: theme.accent,
    accentDeep: theme.accentDeep,
    paper: theme.paper,
    ink: theme.ink,
    button: theme.button,
    template: theme.template === 'energy' ? 'energy' : 'brand',
    ...brandPaintExtras(theme),
  };
}

/**
 * Null means keep sampling the banner and logo (Hypha).
 * An empty theme on an energy community paints Energy without saving it.
 */
export function resolveSpaceThemePaint(
  saved: unknown,
  energyEnabled: boolean,
): SpaceThemePaint | null {
  const theme = parseSpaceTheme(saved);
  if (theme?.template === 'hypha') return null;
  if (theme?.template === 'energy') {
    return (
      paintFromTheme(theme) ??
      (energyEnabled ? paintFromTheme(ENERGY_SPACE_THEME) : null)
    );
  }
  if (theme?.template === 'brand') {
    const fitted =
      theme.accent && theme.accentDeep && theme.paper && theme.ink
        ? fitBrandTheme(theme)
        : theme;
    return (
      paintFromTheme(fitted) ??
      (energyEnabled ? paintFromTheme(ENERGY_SPACE_THEME) : null)
    );
  }
  if (energyEnabled) return paintFromTheme(ENERGY_SPACE_THEME);
  return null;
}

/** True when the paint is the Energy template (fonts + square Energy look). */
export function isEnergySpacePaint(
  paint: Pick<SpaceThemePaint, 'template'> | null | undefined,
): boolean {
  return paint?.template === 'energy';
}

export function activeSpaceThemeChoice(
  saved: unknown,
  energyEnabled: boolean,
): SpaceThemeTemplate {
  const theme = parseSpaceTheme(saved);
  if (theme) return theme.template;
  return energyEnabled ? 'energy' : 'hypha';
}

export type BrandThemeDraft = {
  accent?: string;
  accentDeep?: string;
  paper?: string;
  ink?: string;
  button?: string;
  fontHeading?: string;
  fontBody?: string;
  card?: string | number;
  labelCase?: string;
  paperDark?: string;
  inkDark?: string;
  accentEnd?: string;
  selection?: string;
  selectionDark?: string;
  panel?: string;
  panelDark?: string;
  line?: string;
  lineDark?: string;
  muted?: string;
  mutedDark?: string;
  input?: string;
  inputDark?: string;
  raised?: string;
  raisedDark?: string;
  toggle?: string;
  toggleDark?: string;
};

/**
 * Keep the brand hue. Darken or lighten until button text and figures clear 4.5:1.
 * Button text is the ink on the accent (the same pair reads on a dark page).
 * Ink is also the call canvas, so it must stay dark enough for white labels.
 */
export function fitBrandTheme(draft: BrandThemeDraft): SpaceTheme {
  const accentIn = optionalHex(draft.accent) ?? ENERGY_SPACE_THEME.accent!;
  const paperIn = optionalHex(draft.paper) ?? ENERGY_SPACE_THEME.paper!;
  const inkIn = optionalHex(draft.ink) ?? ENERGY_SPACE_THEME.ink!;
  const deepIn = optionalHex(draft.accentDeep) ?? accentIn;
  const requested =
    typeof draft.button === 'string'
      ? draft.button.trim().toLowerCase()
      : undefined;
  const button: SpaceButtonShape =
    requested === 'pill' ? 'pill' : requested === 'soft' ? 'soft' : 'square';
  const fontHeading = optionalFontName(draft.fontHeading);
  const fontBody = optionalFontName(draft.fontBody) ?? fontHeading;
  const headingFace = fontHeading ?? fontBody;
  const card = optionalCardShape(draft.card);
  const labelCase = optionalLabelCase(draft.labelCase);
  const paperDarkIn = optionalHex(draft.paperDark);
  const inkDarkIn = optionalHex(draft.inkDark);
  const accentEndIn = optionalHex(draft.accentEnd);
  const selectionIn = optionalHex(draft.selection);
  const selectionDarkIn = optionalHex(draft.selectionDark);

  let paper = paperIn.toLowerCase();
  let ink = inkIn.toLowerCase();
  if (contrastRatio(ink, paper) < CONTRAST_MIN) {
    ink = fitAgainst(ink, paper) ?? ENERGY_SPACE_THEME.ink!;
    if (contrastRatio(ink, paper) < CONTRAST_MIN) {
      paper = fitAgainst(paper, ink) ?? ENERGY_SPACE_THEME.paper!;
    }
  }
  if (contrastRatio(ink, CALL_CANVAS_TEXT) < CONTRAST_MIN) {
    ink = fitAgainst(ink, CALL_CANVAS_TEXT) ?? ENERGY_SPACE_THEME.ink!;
  }
  if (contrastRatio(ink, paper) < CONTRAST_MIN) {
    paper = fitAgainst(paper, ink) ?? ENERGY_SPACE_THEME.paper!;
  }

  let accent = fitAgainst(accentIn, ink) ?? ENERGY_SPACE_THEME.accent!;
  let accentDeep = fitAgainst(deepIn, paper) ?? ENERGY_SPACE_THEME.accentDeep!;

  // A single Energy fallback can leave another pair unreadable. Re-fit, then
  // fall back to the Energy paper and ink if a pair still fails.
  if (contrastRatio(accentDeep, paper) < CONTRAST_MIN) {
    paper = fitAgainst(paper, accentDeep) ?? ENERGY_SPACE_THEME.paper!;
  }
  if (contrastRatio(ink, paper) < CONTRAST_MIN) {
    ink = fitAgainst(ink, paper) ?? ENERGY_SPACE_THEME.ink!;
  }
  if (contrastRatio(ink, CALL_CANVAS_TEXT) < CONTRAST_MIN) {
    ink = fitAgainst(ink, CALL_CANVAS_TEXT) ?? ENERGY_SPACE_THEME.ink!;
  }
  if (contrastRatio(accent, ink) < CONTRAST_MIN) {
    accent = fitAgainst(accent, ink) ?? ENERGY_SPACE_THEME.accent!;
  }
  if (
    contrastRatio(ink, paper) < CONTRAST_MIN ||
    contrastRatio(ink, CALL_CANVAS_TEXT) < CONTRAST_MIN ||
    contrastRatio(accent, ink) < CONTRAST_MIN ||
    contrastRatio(accentDeep, paper) < CONTRAST_MIN
  ) {
    paper = ENERGY_SPACE_THEME.paper!;
    ink = ENERGY_SPACE_THEME.ink!;
    accent = ENERGY_SPACE_THEME.accent!;
    accentDeep = ENERGY_SPACE_THEME.accentDeep!;
  }

  let paperDark = paperDarkIn?.toLowerCase();
  let inkDark = inkDarkIn?.toLowerCase();
  if (paperDark || inkDark) {
    paperDark = paperDark ?? ink;
    inkDark = inkDark ?? paper;
    if (contrastRatio(paperDark, CALL_CANVAS_TEXT) < CONTRAST_MIN) {
      paperDark = fitAgainst(paperDark, CALL_CANVAS_TEXT) ?? ink;
    }
    if (contrastRatio(inkDark, paperDark) < CONTRAST_MIN) {
      inkDark = fitAgainst(inkDark, paperDark) ?? paper;
      if (contrastRatio(inkDark, paperDark) < CONTRAST_MIN) {
        paperDark = fitAgainst(paperDark, inkDark) ?? ink;
      }
    }
    if (
      contrastRatio(inkDark, paperDark) < CONTRAST_MIN ||
      contrastRatio(paperDark, CALL_CANVAS_TEXT) < CONTRAST_MIN
    ) {
      paperDark = undefined;
      inkDark = undefined;
    }
  }

  let accentEnd = accentEndIn?.toLowerCase();
  if (accentEnd) {
    accentEnd = fitAgainst(accentEnd, ink) ?? undefined;
    if (
      accentEnd &&
      (contrastRatio(accentEnd, ink) < CONTRAST_MIN ||
        !gradientLabelReadable(accent, accentEnd, ink))
    ) {
      accentEnd = undefined;
    }
  }

  const selectionGround = selectionDarkIn ? paper : paperDark ?? paper;
  let selection = selectionIn?.toLowerCase();
  if (selection && contrastRatio(selection, selectionGround) < 3) {
    selection = fitAgainst(selection, selectionGround) ?? undefined;
    if (selection && contrastRatio(selection, selectionGround) < 3) {
      selection = undefined;
    }
  }

  const darkGround = paperDark ?? ink;
  const darkText = inkDark ?? paper;
  let selectionDark = selectionDarkIn?.toLowerCase();
  if (selectionDark && contrastRatio(selectionDark, darkGround) < 3) {
    selectionDark = fitAgainst(selectionDark, darkGround) ?? undefined;
    if (selectionDark && contrastRatio(selectionDark, darkGround) < 3) {
      selectionDark = undefined;
    }
  }

  const surfaces = fitBrandSurfaces(draft, {
    paper,
    ink,
    paperDark: darkGround,
    inkDark: darkText,
  });

  const adjusted =
    accent !== accentIn.toLowerCase() ||
    accentDeep !== deepIn.toLowerCase() ||
    ink !== inkIn.toLowerCase() ||
    paper !== paperIn.toLowerCase() ||
    (paperDarkIn !== undefined && paperDark !== paperDarkIn.toLowerCase()) ||
    (inkDarkIn !== undefined && inkDark !== inkDarkIn.toLowerCase()) ||
    (accentEndIn !== undefined && accentEnd !== accentEndIn.toLowerCase()) ||
    (selectionIn !== undefined && selection !== selectionIn.toLowerCase()) ||
    (selectionDarkIn !== undefined &&
      selectionDark !== selectionDarkIn.toLowerCase()) ||
    surfaces.dropped ||
    ((paperDarkIn !== undefined || inkDarkIn !== undefined) &&
      paperDark === undefined);

  return {
    template: 'brand',
    accent,
    accentDeep,
    paper,
    ink,
    button,
    ...(headingFace ? { fontHeading: headingFace } : {}),
    ...(fontBody ? { fontBody } : {}),
    ...(card === 'soft' ? { card } : {}),
    ...(labelCase === 'sentence' ? { labelCase } : {}),
    ...(paperDark ? { paperDark } : {}),
    ...(inkDark ? { inkDark } : {}),
    ...(accentEnd ? { accentEnd } : {}),
    ...(selection ? { selection } : {}),
    ...(selectionDark ? { selectionDark } : {}),
    ...surfaces.kept,
    note: adjusted ? 'adjusted' : undefined,
  };
}

function fitBrandSurfaces(
  draft: BrandThemeDraft,
  ground: { paper: string; ink: string; paperDark: string; inkDark: string },
): {
  kept: Partial<Pick<SpaceTheme, BrandSurfaceKey>>;
  dropped: boolean;
} {
  const kept: Partial<Pick<SpaceTheme, BrandSurfaceKey>> = {};
  let dropped = false;
  const rules: Array<{
    key: BrandSurfaceKey;
    text?: string;
    against?: string;
  }> = [
    { key: 'panel', text: ground.ink },
    { key: 'panelDark', text: ground.inkDark },
    { key: 'line' },
    { key: 'lineDark' },
    { key: 'muted', against: ground.paper },
    { key: 'mutedDark', against: ground.paperDark },
    { key: 'input', text: ground.ink },
    { key: 'inputDark', text: ground.inkDark },
    { key: 'raised', text: ground.ink },
    { key: 'raisedDark', text: ground.inkDark },
    { key: 'toggle', text: ground.ink },
    { key: 'toggleDark', text: ground.inkDark },
  ];
  for (const rule of rules) {
    const named = optionalHex(draft[rule.key])?.toLowerCase();
    if (!named) continue;
    const readable =
      (!rule.text || contrastRatio(rule.text, named) >= CONTRAST_MIN) &&
      (!rule.against || contrastRatio(named, rule.against) >= CONTRAST_MIN);
    if (!readable) {
      dropped = true;
      continue;
    }
    kept[rule.key] = named;
  }
  return { kept, dropped };
}

const BLOCKED_HOSTS = new Set(['localhost', 'localhost.localdomain']);

function isBlockedIpv4(host: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return false;
  const parts = match.slice(1).map((part) => Number(part));
  if (parts.some((part) => part > 255)) return true;
  const a = parts[0] ?? 0;
  const b = parts[1] ?? 0;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function ipv6Hextets(host: string): number[] | null {
  if (host.split('::').length > 2) return null;
  const [head = '', tail = ''] = host.split('::');
  const parse = (part: string): number[] | null => {
    if (!part) return [];
    const bits = part.split(':');
    const out: number[] = [];
    for (let index = 0; index < bits.length; index += 1) {
      const bit = bits[index] ?? '';
      if (bit.includes('.')) {
        if (index !== bits.length - 1) return null;
        const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(bit);
        if (!match) return null;
        const nums = match.slice(1).map((value) => Number(value));
        if (nums.some((value) => value > 255)) return null;
        const n0 = nums[0] ?? 0;
        const n1 = nums[1] ?? 0;
        const n2 = nums[2] ?? 0;
        const n3 = nums[3] ?? 0;
        out.push((n0 << 8) | n1, (n2 << 8) | n3);
        continue;
      }
      if (!/^[0-9a-f]{1,4}$/i.test(bit)) return null;
      out.push(Number.parseInt(bit, 16));
    }
    return out;
  };
  const left = parse(head);
  if (!left) return null;
  if (!host.includes('::')) return left.length === 8 ? left : null;
  const right = parse(tail);
  if (!right) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 0) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

/** IPv4-mapped IPv6, dotted (`::ffff:127.0.0.1`) or hex (`::ffff:7f00:1`). */
function mappedIpv4(host: string): string | null {
  const parts = ipv6Hextets(host);
  if (!parts) return null;
  const prefix = parts.slice(0, 5);
  if (prefix.some((part) => part !== 0) || parts[5] !== 0xffff) return null;
  const hi = parts[6] ?? 0;
  const lo = parts[7] ?? 0;
  return `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
}

function isBlockedIpv6(host: string): boolean {
  if (
    host === '::' ||
    host === '::1' ||
    host === '0:0:0:0:0:0:0:1' ||
    host === '0:0:0:0:0:0:0:0'
  ) {
    return true;
  }
  const mappedV4 = mappedIpv4(host);
  if (mappedV4) return isBlockedIpv4(mappedV4);
  const first = host.startsWith('::') ? '0' : host.split(':')[0] ?? '0';
  const value = Number.parseInt(first || '0', 16);
  if (Number.isNaN(value)) return true;
  if (value >= 0xfc00 && value <= 0xfdff) return true;
  if (value >= 0xfe80 && value <= 0xfebf) return true;
  if (value >= 0xff00) return true;
  return false;
}

/** True for loopback, link-local, and private addresses, including IPv6. */
export function isBlockedIp(address: string): boolean {
  const host = address
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .split('%')[0];
  if (!host) return true;
  if (host.includes(':')) return isBlockedIpv6(host);
  return isBlockedIpv4(host);
}

/** Public https only. Private hosts, localhost, and non-https are refused. */
export function isPublicHttpsUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || BLOCKED_HOSTS.has(host)) return false;
  if (host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (isBlockedIp(host)) return false;
  return true;
}
