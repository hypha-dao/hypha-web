'use client';

const STORAGE_KEY = 'hypha:auth-return-path:v1';

const DHO_SPACE_CONTEXT_PATH = /^\/[^/]+\/dho\/[^/]+/;

/** Only these query keys ride through signup/login with the space return path. */
const PRESERVED_AUTH_RETURN_PARAMS = ['invite', 'layout'] as const;

export function isDhoSpaceContextPath(pathname: string): boolean {
  return DHO_SPACE_CONTEXT_PATH.test(pathnameFromAuthReturnValue(pathname));
}

export function pathnameFromAuthReturnValue(value: string): string {
  const trimmed = value.trim();
  const queryIndex = trimmed.indexOf('?');
  return queryIndex === -1 ? trimmed : trimmed.slice(0, queryIndex);
}

export function searchFromAuthReturnValue(value: string): string {
  const trimmed = value.trim();
  const queryIndex = trimmed.indexOf('?');
  return queryIndex === -1 ? '' : trimmed.slice(queryIndex);
}

/**
 * Keep invite + layout on the return URL. Drop everything else so auth cannot
 * carry arbitrary query state.
 */
export function pickAuthReturnSearch(search: string): string {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  if (!raw.trim()) return '';
  const input = new URLSearchParams(raw);
  const output = new URLSearchParams();
  for (const key of PRESERVED_AUTH_RETURN_PARAMS) {
    const value = input.get(key)?.trim();
    if (value) output.set(key, value);
  }
  const qs = output.toString();
  return qs ? `?${qs}` : '';
}

export function saveAuthReturnPath(pathname: string, search = ''): void {
  // A later sign-in from Home or signup must not forget the space link
  // that brought this person here.
  const pathOnly = pathnameFromAuthReturnValue(pathname);
  if (!isDhoSpaceContextPath(pathOnly)) {
    return;
  }

  const fromPath = searchFromAuthReturnValue(pathname);
  const preserved = pickAuthReturnSearch(fromPath || search);

  try {
    window.sessionStorage.setItem(STORAGE_KEY, `${pathOnly}${preserved}`);
  } catch {
    // Ignore storage failures; auth redirects fall back to default routes.
  }
}

export function peekAuthReturnPath(): string | null {
  try {
    const value = window.sessionStorage.getItem(STORAGE_KEY)?.trim();
    if (!value) return null;
    return isDhoSpaceContextPath(value) ? value : null;
  } catch {
    return null;
  }
}

export function consumeAuthReturnPath(): string | null {
  const value = peekAuthReturnPath();
  if (!value) return null;

  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }

  return value;
}

export function clearAuthReturnPath(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage failures.
  }
}
