import { describe, expect, it } from 'vitest';
import {
  brandBannerTextTone,
  type BannerSample,
} from '../brand-banner-text-tone';

const INK = '#153b32';
const TEAL: readonly [number, number, number] = [26, 130, 123];
const CORAL: readonly [number, number, number] = [226, 133, 125];
const PALE: readonly [number, number, number] = [232, 236, 230];

function solid(
  width: number,
  height: number,
  left: readonly [number, number, number],
  right: readonly [number, number, number] = left,
): BannerSample {
  const data = new Uint8ClampedArray(width * height * 4);
  const mid = Math.floor(width / 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const colour = x < mid ? left : right;
      const i = (y * width + x) * 4;
      data[i] = colour[0];
      data[i + 1] = colour[1];
      data[i + 2] = colour[2];
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

describe('brandBannerTextTone', () => {
  it('keeps light text on a dark teal cover', () => {
    expect(brandBannerTextTone(solid(16, 8, TEAL), INK)).toBe('dark');
  });

  it('uses ink on a light coral cover', () => {
    expect(brandBannerTextTone(solid(16, 8, CORAL), INK)).toBe('light');
  });

  it('ignores a pale mark on the right when the text side is dark', () => {
    expect(brandBannerTextTone(solid(16, 8, TEAL, PALE), INK)).toBe('dark');
  });
});
