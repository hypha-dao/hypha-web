import { describe, expect, it } from 'vitest';
import { stageHeightWithinFooter } from '../ecosystem-stage-height';

describe('stageHeightWithinFooter', () => {
  it('keeps a deep square from painting through the footer', () => {
    expect(
      stageHeightWithinFooter({
        room: 360,
        stageWidth: 900,
        footerClearance: 400,
        wantsSquare: true,
        maxPx: 512,
      }),
    ).toBe(400);
  });

  it('still caps an unconstrained square at the stage maximum', () => {
    expect(
      stageHeightWithinFooter({
        room: 300,
        stageWidth: 900,
        footerClearance: null,
        wantsSquare: true,
        maxPx: 512,
      }),
    ).toBe(512);
  });

  it('keeps a short measured slot when the footer leaves little room', () => {
    expect(
      stageHeightWithinFooter({
        room: 480,
        stageWidth: 640,
        footerClearance: 40,
        wantsSquare: false,
        maxPx: 512,
      }),
    ).toBe(40);
  });
});
