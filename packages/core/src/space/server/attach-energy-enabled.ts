import { inArray } from 'drizzle-orm';
import { energyCommunities } from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';

function missingEnergyTable(error: unknown): boolean {
  const candidate = error as { code?: string; message?: string } | null;
  return (
    candidate?.code === '42P01' &&
    (candidate.message?.includes('energy_communities') ?? false)
  );
}

/** Marks which of these spaces show the Energy screen. */
export async function attachEnergyEnabled<T extends { id: number }>(
  rows: T[],
  { db }: DbConfig,
): Promise<Array<T & { energyEnabled: boolean }>> {
  if (rows.length === 0) return [];
  let enabled = new Set<number>();
  try {
    const found = await db
      .select({ spaceId: energyCommunities.spaceId })
      .from(energyCommunities)
      .where(
        inArray(
          energyCommunities.spaceId,
          rows.map((row) => row.id),
        ),
      );
    enabled = new Set(found.map((row) => row.spaceId));
  } catch (error) {
    if (!missingEnergyTable(error)) throw error;
  }
  return rows.map((row) => ({
    ...row,
    energyEnabled: enabled.has(row.id),
  }));
}
