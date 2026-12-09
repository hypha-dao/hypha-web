import 'server-only';

import type { DatabaseInstance } from '../../server';
import {
  matrixEnvironmentFallbackOrder,
  preferredMatrixEnvironment,
} from './matrix-environment';
import { findMatrixUserIdsByPersonIds } from './queries';

/**
 * A person's Matrix account: the one of this app's environment, else of another environment that
 * shares the server; null when none is linked. A lookup that fails throws, so a caller never
 * mistakes an error for "no account".
 */
export async function resolvePersonMatrixUserId(
  { personId }: { personId: number },
  { db }: { db: DatabaseInstance },
): Promise<string | null> {
  for (const environment of matrixEnvironmentFallbackOrder(
    preferredMatrixEnvironment(),
  )) {
    const [row] = await findMatrixUserIdsByPersonIds(
      { personIds: [personId], environment },
      { db },
    );
    const matrixUserId = row?.matrixUserId?.trim();
    if (matrixUserId) return matrixUserId;
  }
  return null;
}
