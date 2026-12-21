import { contrastRatio, isHexColor } from '@hypha-platform/core/space/theme';
import { toCanvasSampleSrc } from '../../common/optimize-remote-image';

export type BrandBannerCoverTone = 'dark' | 'light';

export type BannerSample = {
  data: ArrayLike<number>;
  width: number;
  height: number;
};

type Rgb = readonly [number, number, number];

const WHITE = '#ffffff';
const DEFAULT_INK = '#153b32';

function rgbToHex([r, g, b]: Rgb): string {
  const part = (n: number) =>
    Math.min(255, Math.max(0, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`;
}

export function parseHexColor(raw: string): string | null {
  const value = raw.trim();
  if (isHexColor(value)) return value.toLowerCase();
  if (/^[0-9a-fA-F]{6}$/.test(value)) return `#${value.toLowerCase()}`;
  return null;
}

/**
 * Title and purpose sit on the left of the cover. Sample that half so a pale
 * mark on the right does not flip the text colour.
 */
function meanLeftHalf(sample: BannerSample): Rgb | null {
  const { data, width, height } = sample;
  if (width < 2 || height < 1) return null;
  const mid = Math.max(1, Math.floor(width / 2));
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < mid; x++) {
      const i = (y * width + x) * 4;
      const alpha = data[i + 3] ?? 0;
      if (alpha < 24) continue;
      r += data[i] ?? 0;
      g += data[i + 1] ?? 0;
      b += data[i + 2] ?? 0;
      n += 1;
    }
  }
  if (n === 0) return null;
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

/**
 * Dark cover uses light text. Light cover uses ink.
 * The choice is the colour with the stronger contrast on the text side.
 */
export function brandBannerTextTone(
  sample: BannerSample,
  ink: string = DEFAULT_INK,
): BrandBannerCoverTone {
  const background = meanLeftHalf(sample);
  if (!background) return 'dark';
  const cover = rgbToHex(background);
  const inkHex = parseHexColor(ink) ?? DEFAULT_INK;
  return contrastRatio(inkHex, cover) > contrastRatio(WHITE, cover)
    ? 'light'
    : 'dark';
}

function canvasSampleSrc(src: string): string | null {
  const value = src.trim();
  if (!value) return null;
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  return toCanvasSampleSrc(value, 96, 60);
}

export function sampleBrandBannerTextTone(
  src: string,
  ink: string = DEFAULT_INK,
): Promise<BrandBannerCoverTone | null> {
  return new Promise((resolve) => {
    const friendly = canvasSampleSrc(src);
    if (!friendly || typeof Image === 'undefined') {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const scale = Math.min(96 / img.width, 96 / img.height, 1);
        const width = Math.max(8, Math.round(img.width * scale));
        const height = Math.max(8, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(
          brandBannerTextTone(ctx.getImageData(0, 0, width, height), ink),
        );
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = friendly;
  });
}
