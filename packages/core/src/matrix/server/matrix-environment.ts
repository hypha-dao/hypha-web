import 'server-only';

import { determineEnvironment } from '../../coherence/lib/determine-environment';
import { Environment } from '../../coherence/types';
import { getAppBaseUrl } from '../../common/server/get-app-url';

/**
 * Prod/preview/local share one Dendrite; `matrix_user_links` rows are still
 * keyed by environment. Prefer the caller's env, then fall through so a
 * Vercel preview or localhost can resolve `@prod_privy_…` members.
 */
export function matrixEnvironmentFallbackOrder(
  preferred: Environment,
): Environment[] {
  return [
    preferred,
    Environment.PRODUCTION,
    Environment.PREVIEW,
    Environment.DEVELOPMENT,
  ].filter((environment, index, all) => all.indexOf(environment) === index);
}

export function preferredMatrixEnvironment(): Environment {
  const fromUrl = determineEnvironment(getAppBaseUrl());
  if (fromUrl) return fromUrl;
  const vercel = process.env.VERCEL_ENV;
  if (vercel === 'production') return Environment.PRODUCTION;
  if (vercel === 'preview') return Environment.PREVIEW;
  return Environment.DEVELOPMENT;
}
