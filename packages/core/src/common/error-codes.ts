/**
 * An error's name and code, for a log that must not carry its message: a driver's can hold the
 * statement or the host, an RPC client's the request.
 */
export function errorCodes(error: unknown): { name?: string; code?: unknown } {
  const e = error as {
    name?: string;
    code?: unknown;
    cause?: { code?: unknown };
  } | null;
  return { name: e?.name, code: e?.code ?? e?.cause?.code };
}
