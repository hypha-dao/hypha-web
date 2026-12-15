/** Query-string readers for the v2 routes: absent stays `undefined`, a bad number is ignored. */

export function intParam(params: URLSearchParams, name: string) {
  const raw = params.get(name);
  if (raw === null || raw.trim() === '') return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isNaN(n) ? undefined : n;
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
