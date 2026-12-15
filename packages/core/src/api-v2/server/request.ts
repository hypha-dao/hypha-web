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
