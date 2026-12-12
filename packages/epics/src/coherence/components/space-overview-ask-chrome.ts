import type { CSSProperties } from 'react';

/**
 * Overview Ask only. Nested `SidebarProvider` defaults to a horizontal dock
 * (`flex` row, `--sidebar-width: 16rem`) — that painted a hairline down the
 * right edge of this embed (title through composer into the main/rail gap).
 * Standalone Ask keeps the icon-rail `border-r`; do not reuse these classes
 * there.
 */
export const SPACE_OVERVIEW_ASK_SECTION_CLASS =
  'box-border w-full min-w-0 overflow-x-clip';

export const SPACE_OVERVIEW_ASK_PROVIDER_CLASS =
  'flex h-auto min-h-[24rem] w-full min-w-0 flex-col overflow-x-clip bg-transparent';

export const SPACE_OVERVIEW_ASK_PROVIDER_STYLE = {
  '--sidebar-width': '100%',
} as CSSProperties;
