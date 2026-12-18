import { cache } from 'react';

import { findSpaceShellBySlug } from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';

/**
 * One space-row read per request. The layout and the screen share it, and
 * it does not load members or documents.
 */
export const getSpaceShell = cache((slug: string) =>
  findSpaceShellBySlug({ slug }, { db }),
);
