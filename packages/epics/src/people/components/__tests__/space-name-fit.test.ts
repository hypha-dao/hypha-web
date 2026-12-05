import { describe, expect, it } from 'vitest';

import {
  SPACE_NAME_END_GAP_PX,
  SPACE_NAME_ICON_PX,
  SPACE_NAME_INLINE_CHROME_PX,
  SPACE_NAME_OVERLAY_CHROME_PX,
  spaceNameFitsInline,
  spaceNameOverlayWidth,
} from '../space-name-fit';

describe('spaceNameFitsInline', () => {
  it('keeps a short name in the row when the profile still has room', () => {
    expect(
      spaceNameFitsInline({
        availablePx: 160,
        labelPx: 96,
        collapsed: false,
      }),
    ).toBe(true);
  });

  it('collapses a long name that would push the profile out of the row', () => {
    expect(
      spaceNameFitsInline({
        availablePx: 140,
        labelPx: 180,
        collapsed: false,
      }),
    ).toBe(false);
  });

  it('waits for a measurement before collapsing', () => {
    expect(
      spaceNameFitsInline({
        availablePx: Number.POSITIVE_INFINITY,
        labelPx: 180,
        collapsed: false,
      }),
    ).toBe(true);
  });

  it('collapses when the trailing cluster already fills the row', () => {
    expect(
      spaceNameFitsInline({
        availablePx: 0,
        labelPx: 180,
        collapsed: false,
      }),
    ).toBe(false);
  });

  it('asks for a little extra room before a collapsed name returns inline', () => {
    const availablePx = 180 + SPACE_NAME_INLINE_CHROME_PX + 1;
    expect(
      spaceNameFitsInline({
        availablePx,
        labelPx: 180,
        collapsed: false,
      }),
    ).toBe(true);
    expect(
      spaceNameFitsInline({
        availablePx,
        labelPx: 180,
        collapsed: true,
      }),
    ).toBe(false);
  });
});

describe('spaceNameOverlayWidth', () => {
  it('grows only as wide as the label', () => {
    expect(
      spaceNameOverlayWidth({
        labelPx: 80,
        roomPx: 320,
      }),
    ).toBe(80 + SPACE_NAME_OVERLAY_CHROME_PX);
  });

  it('stops before the language and profile cluster', () => {
    const roomPx = 160;
    expect(
      spaceNameOverlayWidth({
        labelPx: 400,
        roomPx,
      }),
    ).toBe(roomPx - SPACE_NAME_END_GAP_PX);
  });

  it('never shrinks below the icon hit target', () => {
    expect(
      spaceNameOverlayWidth({
        labelPx: 0,
        roomPx: 20,
      }),
    ).toBe(SPACE_NAME_ICON_PX);
  });
});
