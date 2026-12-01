import { describe, expect, it } from 'vitest';

import {
  CALL_FEED_VIDEO_LABEL_CHIP_TONE_CLASS,
  CALL_FEED_VIDEO_LABEL_MIN_HEIGHT_CLASS,
  callTileLabelChipStyle,
  resolveCallFeedAudioScrimLayout,
  resolveCallFeedVideoParticipantLabelLayout,
} from '../call-feed-tile-chrome';

describe('resolveCallFeedAudioScrimLayout', () => {
  it('centers avatar, name, and waves in panel dock tiles', () => {
    const layout = resolveCallFeedAudioScrimLayout({
      isPip: false,
      isFullView: false,
      isDocumentPipOpen: false,
    });
    expect(layout.panelDockTile).toBe(true);
    expect(layout.scrimClass).toContain('items-center');
    expect(layout.scrimClass).toContain('justify-center');
    expect(layout.scrimClass).not.toContain('items-start');
    expect(layout.contentClass).toContain('items-center');
    expect(layout.avatarClass).toContain('h-10 w-10');
    expect(layout.waveClass).toContain('mx-auto');
  });

  it('centers content in full-view audio tiles', () => {
    const layout = resolveCallFeedAudioScrimLayout({
      isPip: false,
      isFullView: true,
      isDocumentPipOpen: false,
    });
    expect(layout.scrimClass).toContain('justify-center');
    expect(layout.avatarClass).toContain('h-20 w-20');
    expect(layout.waveSize).toBe('lg');
  });

  it('uses compact centered layout in PiP', () => {
    const layout = resolveCallFeedAudioScrimLayout({
      isPip: true,
      isFullView: false,
      isDocumentPipOpen: true,
    });
    expect(layout.scrimClass).toContain('justify-center');
    expect(layout.waveSize).toBe('sm');
  });

  it('adds vertical gap between avatar and name on mobile panel tiles', () => {
    const layout = resolveCallFeedAudioScrimLayout({
      isPip: false,
      isFullView: false,
      isDocumentPipOpen: false,
      panelMobileLayout: true,
    });
    expect(layout.contentClass).toContain('gap-1.5');
  });
});

describe('resolveCallFeedVideoParticipantLabelLayout', () => {
  it('is one square chip at the bottom start (not a full-width bar), placed by the tile', () => {
    const dock = resolveCallFeedVideoParticipantLabelLayout({
      isFullView: false,
      compactTileLayout: false,
    });
    expect(dock.barClass).toContain(CALL_FEED_VIDEO_LABEL_CHIP_TONE_CLASS);
    expect(dock.barClass).toContain('w-max');
    expect(dock.barClass).not.toContain('inset-x-0');
    expect(dock.barClass).not.toContain('w-full');
    expect(dock.barClass).not.toMatch(/\brounded-(md|lg|xl)\b/);
    /** Its place comes from the edge distance plus the chrome offsets (inline style). */
    expect(dock.barClass).not.toMatch(/\b(bottom|start)-\d/);
    expect(dock.edgePx).toBe(6);
    expect(dock.muteTextSrOnly).toBe(true);

    const pip = resolveCallFeedVideoParticipantLabelLayout({
      isFullView: false,
      compactTileLayout: true,
    });
    expect(pip.edgePx).toBe(4);
    expect(pip.barClass).toContain('text-[10px]');

    const full = resolveCallFeedVideoParticipantLabelLayout({
      isFullView: true,
      compactTileLayout: false,
    });
    expect(full.barClass).toContain(CALL_FEED_VIDEO_LABEL_MIN_HEIGHT_CLASS);
    expect(full.edgePx).toBe(8);
    expect(full.muteTextSrOnly).toBe(false);
  });

  it('uses a compact chip on mobile panel tiles', () => {
    const mobile = resolveCallFeedVideoParticipantLabelLayout({
      isFullView: false,
      compactTileLayout: false,
      panelMobileLayout: true,
    });
    expect(mobile.barClass).toContain('text-[9px]');
    expect(mobile.barClass).toContain('text-zinc-50');
    expect(mobile.edgePx).toBe(4);
    expect(mobile.barClass).not.toContain(
      CALL_FEED_VIDEO_LABEL_MIN_HEIGHT_CLASS,
    );
  });

  it('moves with the chrome offsets smoothly, without motion when reduced', () => {
    const dock = resolveCallFeedVideoParticipantLabelLayout({
      isFullView: false,
      compactTileLayout: false,
    });
    expect(dock.barClass).toContain('transition-[bottom,inset-inline-start]');
    expect(dock.barClass).toContain('motion-reduce:transition-none');
  });
});

describe('callTileLabelChipStyle', () => {
  it('bounds a long label by the start offset and the edge inset on both sides', () => {
    const style = callTileLabelChipStyle(6);
    expect(style.insetInlineStart).toBe(
      'calc(var(--call-tile-chrome-start, 0px) + 6px)',
    );
    expect(style.bottom).toBe(
      'calc(var(--call-tile-chrome-bottom, 0px) + 6px)',
    );
    expect(style.maxWidth).toBe(
      'calc(100% - var(--call-tile-chrome-start, 0px) - 12px)',
    );
    /** The class no longer carries a width bound that ignores the offset. */
    const layout = resolveCallFeedVideoParticipantLabelLayout({
      isFullView: true,
      compactTileLayout: false,
    });
    expect(layout.barClass).not.toMatch(/max-w-\[calc/);
  });
});
