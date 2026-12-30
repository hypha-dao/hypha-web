const PIPELINE_LANE_COLLAPSE_STORAGE_KEY_PREFIX =
  'hypha.pipelineCollapsedLanes.';

/** The Task Board uses the same lanes and keeps its own collapsed list. */
export const TASK_BOARD_LANE_COLLAPSE_STORAGE_KEY_PREFIX =
  'hypha.taskBoardCollapsedLanes.';

export function parseCollapsedPipelineLanes(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [
      ...new Set(
        parsed.filter(
          (slug): slug is string =>
            typeof slug === 'string' && slug.trim().length > 0,
        ),
      ),
    ];
  } catch {
    return [];
  }
}

export function toggleCollapsedPipelineLane(
  collapsed: readonly string[],
  laneSlug: string,
): string[] {
  return collapsed.includes(laneSlug)
    ? collapsed.filter((slug) => slug !== laneSlug)
    : [...collapsed, laneSlug];
}

export function readCollapsedPipelineLanes(
  spaceSlug: string,
  keyPrefix: string = PIPELINE_LANE_COLLAPSE_STORAGE_KEY_PREFIX,
): string[] {
  if (typeof window === 'undefined' || !spaceSlug) return [];
  try {
    return parseCollapsedPipelineLanes(
      localStorage.getItem(`${keyPrefix}${spaceSlug}`),
    );
  } catch {
    return [];
  }
}

export function writeCollapsedPipelineLanes(
  spaceSlug: string,
  laneSlugs: readonly string[],
  keyPrefix: string = PIPELINE_LANE_COLLAPSE_STORAGE_KEY_PREFIX,
): void {
  if (typeof window === 'undefined' || !spaceSlug) return;
  try {
    localStorage.setItem(`${keyPrefix}${spaceSlug}`, JSON.stringify(laneSlugs));
  } catch {
    // ignore quota / privacy mode
  }
}
