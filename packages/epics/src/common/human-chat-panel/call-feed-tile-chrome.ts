import { cn } from '@hypha-platform/ui-utils';

/** WCUX-LAYOUT-5 — participant label chip minimum height on large tiles. */
export const CALL_FEED_VIDEO_LABEL_MIN_HEIGHT_CLASS = 'min-h-[1.75rem]';

/**
 * Tile chips sit on quiet dark glass — always light glyphs so light-mode `text-foreground` on
 * ancestors cannot turn labels black-on-dark. Square, like the rest of Hypha.
 */
export const CALL_FEED_VIDEO_LABEL_CHIP_TONE_CLASS =
  'bg-black/55 text-zinc-50 backdrop-blur-sm';

/** Name line inside the chip — beats light-theme `text-foreground` inheritance. */
export const CALL_FEED_VIDEO_LABEL_NAME_CLASS =
  'font-medium leading-snug !text-zinc-50';

/**
 * Ground of a tile without a picture (camera off, joining): a quiet lift of the ink canvas, the
 * same in both themes.
 */
export const CALL_TILE_QUIET_GROUND_CLASS =
  'bg-[color:color-mix(in_srgb,white_5%,var(--hypha-ink,#040404))]';

export type CallFeedAudioScrimLayout = {
  panelDockTile: boolean;
  scrimClass: string;
  contentClass: string;
  avatarClass: string;
  avatarIconClass: string;
  nameClass: string;
  waveSize: 'sm' | 'md' | 'lg';
  waveClass: string;
  mutedClass: string;
};

/**
 * Camera-off tile: the avatar and the voice waves centred on a quiet ground (the name and the
 * mic state are in the label chip). Panel dock tiles use compact sizing so content fits inside
 * 16:9 cells.
 */
export function resolveCallFeedAudioScrimLayout(input: {
  isPip: boolean;
  isFullView: boolean;
  isDocumentPipOpen: boolean;
  panelMobileLayout?: boolean;
}): CallFeedAudioScrimLayout {
  const panelDockTile =
    !input.isFullView && !input.isPip && !input.isDocumentPipOpen;
  const panelMobileTile = panelDockTile && Boolean(input.panelMobileLayout);

  /** A size container: the avatar never takes more than about a third of the tile. */
  const scrimClass = cn(
    'relative z-[2] flex h-full min-h-0 w-full flex-col items-center justify-center overflow-hidden text-center text-zinc-50 [container-type:size]',
    CALL_TILE_QUIET_GROUND_CLASS,
    input.isPip
      ? 'gap-1.5 p-2'
      : input.isFullView
      ? 'gap-3 p-4'
      : 'gap-1.5 p-2',
  );

  const contentClass = cn(
    'relative flex min-h-0 w-full max-w-full flex-col items-center justify-center',
    panelMobileTile ? 'gap-1.5' : 'gap-2',
  );

  const avatarClass = cn(
    'relative flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/8 text-zinc-300 ring-1 ring-white/15 max-h-[34cqmin] max-w-[34cqmin]',
    input.isPip
      ? 'h-8 w-8'
      : input.isFullView
      ? 'h-20 w-20 sm:h-24 sm:w-24'
      : panelMobileTile
      ? 'h-8 w-8'
      : panelDockTile
      ? 'h-10 w-10'
      : 'h-14 w-14',
  );

  const avatarIconClass = cn(
    'max-h-[55%] max-w-[55%]',
    input.isPip
      ? 'h-4 w-4'
      : input.isFullView
      ? 'h-10 w-10 sm:h-12 sm:w-12'
      : panelMobileTile
      ? 'h-4 w-4'
      : panelDockTile
      ? 'h-5 w-5'
      : 'h-7 w-7',
  );

  const nameClass = cn(
    'max-w-full shrink-0 font-medium text-zinc-50',
    input.isPip
      ? 'line-clamp-2 text-[10px] leading-tight'
      : input.isFullView
      ? 'line-clamp-2 text-base sm:text-lg'
      : panelMobileTile
      ? 'line-clamp-1 text-[10px] leading-tight'
      : panelDockTile
      ? 'line-clamp-1 text-xs leading-snug'
      : 'line-clamp-2 text-sm',
  );

  const waveSize: CallFeedAudioScrimLayout['waveSize'] = input.isPip
    ? 'sm'
    : input.isFullView
    ? 'lg'
    : panelDockTile
    ? 'sm'
    : 'md';

  const waveClass = cn(
    'mx-auto shrink-0',
    input.isPip
      ? 'max-w-[5.5rem]'
      : input.isFullView
      ? 'w-full max-w-[min(24rem,96%)]'
      : panelDockTile
      ? 'max-w-[min(10rem,92%)]'
      : 'max-w-[min(16rem,90%)]',
  );

  const mutedClass = cn(
    'inline-flex shrink-0 items-center justify-center gap-1 font-medium text-destructive',
    input.isPip ? 'text-[9px]' : 'text-xs',
  );

  return {
    panelDockTile,
    scrimClass,
    contentClass,
    avatarClass,
    avatarIconClass,
    nameClass,
    waveSize,
    waveClass,
    mutedClass,
  };
}

export type CallFeedVideoParticipantLabelLayout = {
  /** The chip: tone and size. Its place comes from `edgePx` and the chrome offsets (inline style). */
  barClass: string;
  /** Distance from the tile's bottom and start edges, before the chrome offsets. */
  edgePx: number;
  /** Hide mute word on narrow tiles — icon stays visible; label remains for SR. */
  muteTextSrOnly: boolean;
};

/**
 * Inline place of the label chip: the edge distance plus the chrome offsets of the tile wrapper
 * (CSS variables, no re-render to move). Its width is bounded by what is left of the tile after
 * the start offset and the edge inset on both sides, so a long name never runs out of the tile.
 */
export function callTileLabelChipStyle(edgePx: number): {
  bottom: string;
  insetInlineStart: string;
  maxWidth: string;
} {
  return {
    bottom: `calc(var(--call-tile-chrome-bottom, 0px) + ${edgePx}px)`,
    insetInlineStart: `calc(var(--call-tile-chrome-start, 0px) + ${edgePx}px)`,
    maxWidth: `calc(100% - var(--call-tile-chrome-start, 0px) - ${
      edgePx * 2
    }px)`,
  };
}

/**
 * The one label chip of a tile, bottom start: mic state, then the name (not a full-width bar).
 */
export function resolveCallFeedVideoParticipantLabelLayout(input: {
  isFullView: boolean;
  compactTileLayout: boolean;
  panelMobileLayout?: boolean;
}): CallFeedVideoParticipantLabelLayout {
  const compactChrome = input.compactTileLayout;
  const panelMobileChrome =
    Boolean(input.panelMobileLayout) && !input.isFullView && !compactChrome;

  return {
    barClass: cn(
      /** Max width comes from `callTileLabelChipStyle` (it follows the start offset). */
      'absolute z-10 flex w-max items-center gap-1 rounded-[var(--call-tile-chip-radius,0px)]',
      CALL_FEED_VIDEO_LABEL_CHIP_TONE_CLASS,
      'transition-[bottom,inset-inline-start] duration-200 ease-out motion-reduce:transition-none',
      panelMobileChrome
        ? 'min-h-0 px-1 py-px text-[9px] font-medium leading-3'
        : compactChrome
        ? 'min-h-[18px] px-1.5 py-0.5 text-[10px] leading-4'
        : input.isFullView
        ? cn(
            CALL_FEED_VIDEO_LABEL_MIN_HEIGHT_CLASS,
            'px-2 py-0.5 text-xs leading-snug',
          )
        : 'min-h-[22px] px-1.5 py-0.5 text-[11px] leading-4',
    ),
    edgePx: input.isFullView ? 8 : compactChrome || panelMobileChrome ? 4 : 6,
    /** Icon-only mute on dock/PiP chips; the large view shows the word as well. */
    muteTextSrOnly: !input.isFullView,
  };
}
