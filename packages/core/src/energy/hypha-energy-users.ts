/**
 * Resolve a space member onto a Hypha.API community user.
 *
 * `GET /v1/communities/{id}/users` returns `walletAddress` and `meterId`.
 * Some users have `walletAddress: null` (Alex Prate on Ponta, Marieke Post
 * on Netherlands-001), so matching is wallet first (case-insensitive) then
 * on-chain `deviceIds` against `meterId`.
 */

export const HYPHA_ENERGY_DEVICE_IDS_QUERY_MAX = 32;

export type HyphaCommunityUser = {
  id: string;
  fullName?: string;
  meterId: number | null;
  walletAddress: string | null;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function readId(record: Record<string, unknown>): string | null {
  const value = record.id;
  if (typeof value !== 'string') return null;
  const id = value.trim();
  return id || null;
}

function readWallet(record: Record<string, unknown>): string | null {
  const value = record.walletAddress ?? record.wallet_address;
  if (typeof value !== 'string') return null;
  const wallet = value.trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(wallet)) return null;
  return wallet.toLowerCase();
}

function readMeterId(value: unknown): number | null {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) {
    return value;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number(value.trim());
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function normalizeWallet(wallet?: string | null): string | undefined {
  const value = wallet?.trim();
  if (!value) return undefined;
  if (!/^0x[a-fA-F0-9]{40}$/.test(value)) return undefined;
  return value.toLowerCase();
}

/** Unique positive meter ids, capped so a query string cannot grow without bound. */
export function normalizeHyphaEnergyDeviceIds(
  deviceIds?: readonly number[] | null,
): number[] {
  if (!deviceIds || deviceIds.length === 0) return [];
  const unique = new Set<number>();
  for (const id of deviceIds) {
    if (!Number.isInteger(id) || id <= 0) continue;
    unique.add(id);
    if (unique.size >= HYPHA_ENERGY_DEVICE_IDS_QUERY_MAX) break;
  }
  return [...unique].sort((left, right) => left - right);
}

/**
 * Parse `deviceIds=1,11` from the telemetry query string.
 * Rejects non-integers so a crafted query cannot fan out.
 */
export function hyphaEnergyDeviceIdsQuery(
  raw?: string | null,
): number[] | undefined {
  if (!raw?.trim()) return undefined;
  const parsed: number[] = [];
  for (const part of raw.split(/[,\s]+/)) {
    if (!part) continue;
    if (!/^\d+$/.test(part)) continue;
    const id = Number(part);
    if (!Number.isInteger(id) || id <= 0) continue;
    parsed.push(id);
  }
  const ids = normalizeHyphaEnergyDeviceIds(parsed);
  return ids.length > 0 ? ids : undefined;
}

export function parseHyphaCommunityUsers(body: unknown): HyphaCommunityUser[] {
  const root = asRecord(body);
  const list = Array.isArray(body)
    ? body
    : Array.isArray(root?.data)
    ? root.data
    : [];
  const users: HyphaCommunityUser[] = [];
  for (const item of list) {
    const record = asRecord(item);
    if (!record) continue;
    const id = readId(record);
    if (!id) continue;
    const fullNameRaw = record.fullName ?? record.full_name;
    users.push({
      id,
      fullName:
        typeof fullNameRaw === 'string' && fullNameRaw.trim()
          ? fullNameRaw.trim()
          : undefined,
      meterId: readMeterId(record.meterId ?? record.meter_id),
      walletAddress: readWallet(record),
    });
  }
  return users;
}

/**
 * Wallet match wins when Hypha.API has an address. Otherwise (or when the
 * on-chain wallet is unknown to the API) match `meterId` against `deviceIds`.
 */
export function resolveHyphaCommunityUser(input: {
  users: readonly HyphaCommunityUser[];
  wallet?: string | null;
  deviceIds?: readonly number[] | null;
}): HyphaCommunityUser | null {
  const wallet = normalizeWallet(input.wallet);
  if (wallet) {
    const byWallet = input.users.find((user) => user.walletAddress === wallet);
    if (byWallet) return byWallet;
  }

  const meters = new Set(normalizeHyphaEnergyDeviceIds(input.deviceIds));
  if (meters.size === 0) return null;
  return (
    input.users.find(
      (user) => user.meterId != null && meters.has(user.meterId),
    ) ?? null
  );
}
