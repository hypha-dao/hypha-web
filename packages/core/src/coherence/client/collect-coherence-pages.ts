export type CoherencePage<T> = {
  data: T[];
  hasNextPage: boolean;
};

/**
 * Walk list pages. `singlePage` stops after the first response so an opening
 * strip can paint without downloading the rest of the catalog.
 */
export async function collectCoherencePages<T>(
  fetchPage: (page: number) => Promise<CoherencePage<T>>,
  singlePage: boolean,
): Promise<T[]> {
  const all: T[] = [];
  let page = 1;
  while (true) {
    const payload = await fetchPage(page);
    all.push(...payload.data);
    if (singlePage || !payload.hasNextPage) return all;
    page += 1;
  }
}
