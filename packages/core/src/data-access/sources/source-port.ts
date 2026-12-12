import { createDatabase } from '@hypha-platform/storage-postgres';
import type { Connection } from '../connection';

/**
 * The port a channel's data source is reached through (#2781 PR 4, K149 P1). The resolver picks
 * an adapter by the source's `source_type` and never names a vendor: provider specifics (Neon's
 * pooled host, for one) stay inside the adapter.
 */
export type SourceDescriptor = {
  id: string;
  sourceType: string;
  provider: string;
};

export type OpenedSource = {
  database: Connection;
  close: () => Promise<void>;
};

export type SourceAdapter = {
  /** Opens a small connection pool on the source with its connection secret. */
  open(source: SourceDescriptor, secret: string): OpenedSource;
};

/** Connections each pool may hold: many channels can be open on one server instance. */
export const CHANNEL_POOL_MAX = 3;

/**
 * Neon: requests go through the provider's connection pooler, the endpoint host with `-pooler`
 * (`ep-x-123.region.aws.neon.tech` → `ep-x-123-pooler.region.aws.neon.tech`). A host that already
 * names the pooler, or that is not a Neon endpoint, is left as it is.
 */
export function neonPooledUrl(connectionString: string): string {
  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    return connectionString;
  }
  const [endpoint, ...rest] = url.hostname.split('.');
  if (
    !endpoint ||
    endpoint.endsWith('-pooler') ||
    !endpoint.startsWith('ep-') ||
    !url.hostname.endsWith('.neon.tech')
  )
    return connectionString;
  url.hostname = [`${endpoint}-pooler`, ...rest].join('.');
  return url.toString();
}

/** Postgres sources. The only provider today is Neon (the CHECK on `channel_sources.provider`). */
export const postgresSourceAdapter: SourceAdapter = {
  open(source, secret) {
    const connectionString =
      source.provider === 'neon' ? neonPooledUrl(secret) : secret;
    return createDatabase(connectionString, {
      max: CHANNEL_POOL_MAX,
      // Logged by kind only: a driver error can carry the host.
      onError: (error) =>
        console.warn('[data-access] channel source pool error', {
          sourceId: source.id,
          name: error.name,
          code: (error as { code?: string }).code,
        }),
    });
  },
};

/** Adapters by `source_type` (the CHECK on `channel_sources.source_type` holds the same list). */
export const SOURCE_ADAPTERS: Readonly<Record<string, SourceAdapter>> = {
  postgres: postgresSourceAdapter,
};
