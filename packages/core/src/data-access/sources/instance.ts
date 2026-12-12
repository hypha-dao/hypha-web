import 'server-only';

import { eq } from 'drizzle-orm';
import { controlPlaneSecrets, db } from '@hypha-platform/storage-postgres';
import {
  APP_KEYRING_ENV,
  createSecretStore,
  parseKeyring,
  type SecretTier,
} from '../../secrets';
import type { DbConfig } from '../../common/server/types';
import { createChannelPools, type ChannelPools } from './channel-pools';

/** One encrypted secret row of `control_plane_secrets`, by id, from the given database. */
export async function readSecretRow(id: string, { db }: DbConfig) {
  const [row] = await db
    .select()
    .from(controlPlaneSecrets)
    .where(eq(controlPlaneSecrets.id, id))
    .limit(1);
  return row
    ? {
        id: row.id,
        tier: row.tier as SecretTier,
        keyId: row.keyId,
        payload: row.payload,
      }
    : null;
}

/**
 * The server instance's channel pools (#2781 PR 4). Secrets are read with the app-tier key only
 * (D29: the ops key is never on the request path, so a source whose secret is under the ops key
 * cannot be opened here). `env:` secrets come from the server's environment; `enc:` rows from
 * `control_plane_secrets` in the platform database.
 */
let pools: ChannelPools | undefined;

export function getChannelPools(): ChannelPools {
  if (!pools) {
    const store = createSecretStore({
      keyrings: { app: parseKeyring(process.env[APP_KEYRING_ENV]) },
      rows: {
        // The secrets live in the platform database.
        load: (id) => readSecretRow(id, { db }),
      },
    });
    pools = createChannelPools({
      readSecret: (ref) => store.resolve(ref, 'request'),
    });
  }
  return pools;
}
