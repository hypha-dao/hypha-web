'use server';

import { getSpaceBySlug } from '@hypha-platform/core/server';

export async function readSpaceScreenCount(
  slug: string,
  field: 'memberCount' | 'documentCount',
): Promise<number | null> {
  const space = await getSpaceBySlug({ slug });
  const value = space?.[field];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
