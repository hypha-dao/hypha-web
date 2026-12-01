'use client';

import { useTranslations } from 'next-intl';
import { cn } from '@hypha-platform/ui-utils';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@hypha-platform/ui';
import {
  CALL_CAMERA_LAYOUT_IDS,
  CALL_SHARE_LAYOUT_IDS,
  type CallCameraLayoutId,
  type CallShareLayoutId,
} from './call-layout-solver';

type GlyphId = CallCameraLayoutId | CallShareLayoutId;

type LabelKey =
  | 'callLayoutAuto'
  | 'callLayoutGrid'
  | 'callLayoutSpeaker'
  | 'callLayoutSidebar'
  | 'callLayoutFocus'
  | 'callLayoutMycelium'
  | 'callLayoutSideBySide'
  | 'callLayoutFilmstrip'
  | 'callLayoutSpeakerOnTop';

const LABEL: Record<GlyphId, LabelKey> = {
  auto: 'callLayoutAuto',
  grid: 'callLayoutGrid',
  speaker: 'callLayoutSpeaker',
  sidebar: 'callLayoutSidebar',
  focus: 'callLayoutFocus',
  mycelium: 'callLayoutMycelium',
  shareSide: 'callLayoutSideBySide',
  shareStrip: 'callLayoutFilmstrip',
  shareSpeaker: 'callLayoutSpeakerOnTop',
};

/** [x, y, w, h] in a 20 x 14 box. People are filled; a screen share is an outline. */
type Box = readonly [number, number, number, number];
const PEOPLE: Record<GlyphId, readonly Box[]> = {
  auto: [
    [1, 1, 8.5, 5.5],
    [10.5, 1, 8.5, 5.5],
    [5.75, 7.5, 8.5, 5.5],
  ],
  grid: [
    [1, 1, 8.5, 5.5],
    [10.5, 1, 8.5, 5.5],
    [1, 7.5, 8.5, 5.5],
    [10.5, 7.5, 8.5, 5.5],
  ],
  speaker: [
    [1, 1, 18, 8.5],
    [1, 10.5, 5.3, 2.5],
    [7.35, 10.5, 5.3, 2.5],
    [13.7, 10.5, 5.3, 2.5],
  ],
  sidebar: [
    [1, 1, 13, 12],
    [15, 1, 4, 3.3],
    [15, 5.35, 4, 3.3],
    [15, 9.7, 4, 3.3],
  ],
  focus: [[1, 1, 18, 12]],
  mycelium: [],
  shareSide: [
    [14, 1, 5, 3.6],
    [14, 5.2, 5, 3.6],
    [14, 9.4, 5, 3.6],
  ],
  shareStrip: [
    [1, 10.5, 5.3, 2.5],
    [7.35, 10.5, 5.3, 2.5],
    [13.7, 10.5, 5.3, 2.5],
  ],
  shareSpeaker: [[6.5, 1, 7, 3.5]],
};
const SHARE: Partial<Record<GlyphId, Box>> = {
  shareSide: [1.5, 1.5, 11, 11],
  shareStrip: [1.5, 1.5, 17, 7.5],
  shareSpeaker: [1.5, 6, 17, 6.5],
};

/** A small drawn picture of a layout (decorative: the label carries the meaning). */
export function CallLayoutGlyph({
  id,
  className,
}: {
  id: GlyphId;
  className?: string;
}) {
  const share = SHARE[id];
  return (
    <svg
      viewBox="0 0 20 14"
      width="20"
      height="14"
      className={className}
      aria-hidden
      focusable="false"
    >
      {share ? (
        <rect
          x={share[0]}
          y={share[1]}
          width={share[2]}
          height={share[3]}
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
        />
      ) : null}
      {PEOPLE[id].map(([x, y, w, h]) => (
        <rect
          key={`${x}-${y}`}
          x={x}
          y={y}
          width={w}
          height={h}
          fill="currentColor"
          opacity={id === 'auto' ? 0.55 : 0.85}
        />
      ))}
      {id === 'auto' ? (
        <path
          d="M10 4.2 L11 6.2 L13 7 L11 7.8 L10 9.8 L9 7.8 L7 7 L9 6.2 Z"
          fill="currentColor"
        />
      ) : null}
      {id === 'mycelium' ? (
        <g fill="none" stroke="currentColor" strokeWidth="1">
          <path d="M4 10 C7 7, 8 5, 10 3.5 M10 3.5 C12 6, 13 8, 16 10.5 M4 10 C8 11.5, 12 11.5, 16 10.5" />
          <circle cx="4" cy="10" r="2" fill="currentColor" />
          <circle cx="10" cy="3.5" r="2" fill="currentColor" />
          <circle cx="16" cy="10.5" r="2" fill="currentColor" />
        </g>
      ) : null}
    </svg>
  );
}

type HumanChatPanelCallLayoutMenuProps =
  | {
      mode: 'camera';
      value: CallCameraLayoutId;
      onValueChange: (id: CallCameraLayoutId) => void;
      className?: string;
      triggerClassName?: string;
      side?: 'top' | 'bottom' | 'left' | 'right';
    }
  | {
      mode: 'share';
      value: CallShareLayoutId;
      onValueChange: (id: CallShareLayoutId) => void;
      className?: string;
      /** The call bar's button look (round glyph on dark glass). */
      triggerClassName?: string;
      /** Side the menu opens on: into the call, away from the bar's edge. */
      side?: 'top' | 'bottom' | 'left' | 'right';
    };

/**
 * Layout picker of the large call views (#2597), for every member: the camera layouts without a
 * screen share, the share layouts with one.
 */
export function HumanChatPanelCallLayoutMenu(
  props: HumanChatPanelCallLayoutMenuProps,
) {
  const t = useTranslations('HumanChatPanel');
  const ids: readonly GlyphId[] =
    props.mode === 'camera' ? CALL_CAMERA_LAYOUT_IDS : CALL_SHARE_LAYOUT_IDS;
  const select = (raw: string) => {
    if (props.mode === 'camera') {
      const id = CALL_CAMERA_LAYOUT_IDS.find((entry) => entry === raw);
      if (id) props.onValueChange(id);
    } else {
      const id = CALL_SHARE_LAYOUT_IDS.find((entry) => entry === raw);
      if (id) props.onValueChange(id);
    }
  };
  const label = t(LABEL[props.value]);

  return (
    <div className={props.className}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {props.triggerClassName ? (
            <button
              type="button"
              data-no-dock-drag
              className={props.triggerClassName}
              title={t('callLayoutPickerLabel')}
              aria-label={`${t('callLayoutPickerLabel')}: ${label}`}
            >
              <CallLayoutGlyph id={props.value} className="h-3.5 w-5" />
            </button>
          ) : (
            <Button
              type="button"
              size="icon"
              variant="outline"
              data-no-dock-drag
              className="h-7 w-7 shrink-0 border-border/60 bg-background hover:bg-muted"
              title={t('callLayoutPickerLabel')}
              aria-label={`${t('callLayoutPickerLabel')}: ${label}`}
            >
              <CallLayoutGlyph id={props.value} className="h-3.5 w-5" />
            </Button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side={props.side ?? 'bottom'}
          align={
            props.side === 'left' || props.side === 'right' ? 'center' : 'end'
          }
          sideOffset={8}
          className={cn('z-[200] min-w-[14rem]')}
        >
          {/* `onSelect` (not the group's `onValueChange`): picking the current layout again
              still counts, it leaves a tile focus. */}
          <DropdownMenuRadioGroup value={props.value}>
            {ids.map((id) => (
              <DropdownMenuRadioItem
                key={id}
                value={id}
                onSelect={() => select(id)}
              >
                <span className="inline-flex items-center gap-2">
                  <CallLayoutGlyph id={id} className="h-3.5 w-5 shrink-0" />
                  {t(LABEL[id])}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
