import { cache } from 'react';

import {
  connectionFor,
  findSpaceShellBySlug,
} from '@hypha-platform/core/server';

/**
 * One space-row read per request. The layout and the screen share it, and
 * it does not load members or documents.
 */
export const getSpaceShell = cache((slug: string) =>
  findSpaceShellBySlug(
    { slug },
    {
      db: connectionFor({
        actor: { kind: 'service', name: 'space-shell' },
      }),
    },
  ),
);
