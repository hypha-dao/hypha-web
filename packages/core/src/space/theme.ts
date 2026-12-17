/**
 * A space theme is five values. Hypha keeps sampling its accent from images.
 * Energy and brand themes replace that sampling.
 */

export const SPACE_THEME_TEMPLATES = ['hypha', 'energy', 'brand'] as const;
export const SPACE_BUTTON_SHAPES = ['square', 'soft'] as const;

export type SpaceThemeTemplate = (typeof SPACE_THEME_TEMPLATES)[number];
export type SpaceButtonShape = (typeof SPACE_BUTTON_SHAPES)[number];

export type SpaceTheme = {
  template: SpaceThemeTemplate;
  accent?: string;
  accentDeep?: string;
  paper?: string;
  ink?: string;
  button: SpaceButtonShape;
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
};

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
  button: 'soft',
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const CONTRAST_MIN = 4.5;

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

/** Move lightness until `hex` clears 4.5:1 against `against`, keeping the hue. */
function fitAgainst(hex: string, against: string): string {
  if (contrastRatio(hex, against) >= CONTRAST_MIN) return hex;
  const [r, g, b] = rgb(hex);
  const { l } = rgbToHsl(r, g, b);
  const darker = l >= 0.5;
  for (let step = 1; step <= 16; step += 1) {
    const next = withLightness(hex, darker ? l - step * 0.04 : l + step * 0.04);
    if (contrastRatio(next, against) >= CONTRAST_MIN) return next;
  }
  return withLightness(hex, darker ? 0.28 : 0.72);
}

function optionalHex(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return isHexColor(trimmed) ? trimmed.toLowerCase() : undefined;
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
  if (record.button !== 'square' && record.button !== 'soft') return null;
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
    note,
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
  if (theme?.template === 'energy' || theme?.template === 'brand') {
    return (
      paintFromTheme(theme) ??
      (energyEnabled ? paintFromTheme(ENERGY_SPACE_THEME) : null)
    );
  }
  if (energyEnabled) return paintFromTheme(ENERGY_SPACE_THEME);
  return null;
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
};

/**
 * Keep the brand hue. Darken or lighten until button text and figures clear 4.5:1.
 * Button text is the ink on the accent (the same pair reads on a dark page).
 */
export function fitBrandTheme(draft: BrandThemeDraft): SpaceTheme {
  const accentIn = optionalHex(draft.accent) ?? ENERGY_SPACE_THEME.accent!;
  const paperIn = optionalHex(draft.paper) ?? ENERGY_SPACE_THEME.paper!;
  const inkIn = optionalHex(draft.ink) ?? ENERGY_SPACE_THEME.ink!;
  const deepIn = optionalHex(draft.accentDeep) ?? accentIn;
  const button: SpaceButtonShape = draft.button === 'soft' ? 'soft' : 'square';

  const accent = fitAgainst(accentIn, inkIn);
  const accentDeep = fitAgainst(deepIn, paperIn);
  const adjusted =
    accent !== accentIn.toLowerCase() || accentDeep !== deepIn.toLowerCase();

  return {
    template: 'brand',
    accent,
    accentDeep,
    paper: paperIn.toLowerCase(),
    ink: inkIn.toLowerCase(),
    button,
    note: adjusted ? 'Adjusted so text stays readable.' : undefined,
  };
}

const BLOCKED_HOSTS = new Set(['localhost', 'localhost.localdomain']);

function isBlockedIpv4(host: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return false;
  const parts = match.slice(1).map((part) => Number(part));
  if (parts.some((part) => part > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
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
  if (host === '::1' || host === '0:0:0:0:0:0:0:1') return false;
  if (isBlockedIpv4(host)) return false;
  return true;
}
