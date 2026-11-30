/**
 * Fold-column child layout at lg+. Every tile stays content-sized (shrink-0);
 * the last may grow into leftover space for bottom alignment — never
 * `min-h-0` / `flex-1` / shrink, which crushed holdings and charts into
 * overlapping paint. Guarded by CSS on `[data-overview-column]` too.
 */
export const OVERVIEW_COLUMN_CHILD_LAYOUT =
  'lg:[&>*]:shrink-0 lg:[&>:last-child]:flex lg:[&>:last-child]:grow lg:[&>:last-child]:flex-col';
