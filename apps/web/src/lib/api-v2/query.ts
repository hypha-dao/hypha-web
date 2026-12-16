/** Query-string readers for the v2 routes: absent or empty stays `undefined`. */

/**
 * A whole number, read from the complete value: anything else (`1e5`, `2.5`, `abc`) is `NaN`, which
 * the core builders refuse with 400, so it is never served as a different number.
 */
export function intParam(params: URLSearchParams, name: string) {
  const raw = params.get(name);
  if (raw === null || raw.trim() === '') return undefined;
  return /^-?\d+$/.test(raw.trim()) ? Number(raw) : Number.NaN;
}

/** `true` only for the exact string "true"; absent is `undefined`. */
export function boolParam(params: URLSearchParams, name: string) {
  const raw = params.get(name);
  return raw === null ? undefined : raw === 'true';
}

/** A comma-separated list; absent is `undefined`. */
export function listParam(params: URLSearchParams, name: string) {
  if (!params.has(name)) return undefined;
  return (params.get(name) ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function textParam(params: URLSearchParams, name: string) {
  const raw = params.get(name);
  return raw === null || raw === '' ? undefined : raw;
}
