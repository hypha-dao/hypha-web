/** A request the API refuses before any feature runs (a malformed query). */
export type V2BadRequest = {
  ok: false;
  status: 400;
  error: string;
  code: 'invalid_include' | 'invalid_input';
  message?: string;
};

export function badInclude(
  unknown: string[],
  allowed: readonly string[],
): V2BadRequest {
  return {
    ok: false,
    status: 400,
    error: 'Unknown include block',
    code: 'invalid_include',
    message: `Unknown include: ${unknown.join(', ')}. Allowed: ${allowed.join(
      ', ',
    )}.`,
  };
}

export function badInput(message: string): V2BadRequest {
  return {
    ok: false,
    status: 400,
    error: 'Invalid input',
    code: 'invalid_input',
    message,
  };
}

/** The highest page a list serves: keeps the offset a safe integer for the database. */
export const MAX_PAGE = 10_000;
/** The longest search term, as the MCP tools accept. */
export const MAX_SEARCH_TERM = 200;
/** The most ids or slugs one filter takes. */
export const MAX_FILTER_ITEMS = 100;

/** The range of a Postgres `integer`, the type of a space's on-chain id column. */
const MIN_INT4 = -2147483648;
const MAX_INT4 = 2147483647;

/** A 400 for an out-of-range query value, or null when the query is within the limits. */
export function badLimits(query: {
  page?: number;
  pageSize?: number;
  searchTerm?: string;
  web3SpaceIds?: readonly number[];
  lists?: Record<string, readonly unknown[] | undefined>;
}): V2BadRequest | null {
  for (const name of ['page', 'pageSize'] as const) {
    const value = query[name];
    if (value !== undefined && !Number.isInteger(value))
      return badInput(`${name} must be a whole number.`);
  }
  if (query.web3SpaceIds?.some((id) => id < MIN_INT4 || id > MAX_INT4))
    return badInput(
      `web3SpaceIds must be between ${MIN_INT4} and ${MAX_INT4}.`,
    );
  if (query.page !== undefined && query.page > MAX_PAGE)
    return badInput(`page must be at most ${MAX_PAGE}.`);
  if (
    query.searchTerm !== undefined &&
    query.searchTerm.length > MAX_SEARCH_TERM
  )
    return badInput(
      `searchTerm must be at most ${MAX_SEARCH_TERM} characters.`,
    );
  for (const [name, items] of Object.entries(query.lists ?? {})) {
    if (items && items.length > MAX_FILTER_ITEMS)
      return badInput(`${name} takes at most ${MAX_FILTER_ITEMS} items.`);
  }
  return null;
}

/** The page asked for: page from 1, page size 1 to 100, 20 when not sent. */
export function pageOf(query: { page?: number; pageSize?: number }): {
  page: number;
  pageSize: number;
} {
  return {
    page: Math.max(1, query.page ?? 1),
    pageSize: Math.min(100, Math.max(1, query.pageSize ?? 20)),
  };
}
