'use client';

export type ResolvedSpaceTarget = {
  spaceSlug: string;
  spaceTitle: string;
  roomId: string;
};

const inflightSpaceLookups = new Map<
  string,
  Promise<ResolvedSpaceTarget | null>
>();

function spaceLookupKey(roomId: string, token: string | null): string {
  return `${roomId}\0${token ?? ''}`;
}

/** Resolve a Matrix room id (a space's general chat room) to its space. */
export async function resolveSpaceByMatrixRoom(
  roomId: string,
  getAccessToken?: () => Promise<string | null | undefined>,
): Promise<ResolvedSpaceTarget | null> {
  const trimmed = roomId.trim();
  if (!trimmed) return null;

  let token: string | null = null;
  try {
    token = getAccessToken ? (await getAccessToken()) ?? null : null;
  } catch {
    return null;
  }
  const key = spaceLookupKey(trimmed, token);
  const existing = inflightSpaceLookups.get(key);
  if (existing) return existing;

  const lookup = fetchSpaceByMatrixRoom(trimmed, token);
  inflightSpaceLookups.set(key, lookup);
  try {
    return await lookup;
  } finally {
    if (inflightSpaceLookups.get(key) === lookup) {
      inflightSpaceLookups.delete(key);
    }
  }
}

async function fetchSpaceByMatrixRoom(
  trimmed: string,
  token: string | null,
): Promise<ResolvedSpaceTarget | null> {
  const headers: HeadersInit = {};
  try {
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const res = await fetch(
      `/api/v1/matrix/rooms/${encodeURIComponent(trimmed)}/space`,
      { headers, signal: AbortSignal.timeout(8000) },
    );
    if (!res.ok) return null;

    const data = (await res.json()) as {
      spaceSlug?: string;
      spaceTitle?: string;
      roomId?: string;
    };
    const spaceSlug = data.spaceSlug?.trim();
    if (!spaceSlug) return null;

    return {
      spaceSlug,
      spaceTitle: data.spaceTitle?.trim() || spaceSlug,
      roomId: data.roomId?.trim() || trimmed,
    };
  } catch (error) {
    console.warn('[resolveSpaceByMatrixRoom] lookup failed:', error);
    return null;
  }
}
