import 'server-only';

import {
  deploymentEnvironment,
  determineEnvironmentWithFallback,
} from '../../coherence/lib/determine-environment';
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
  return deploymentEnvironment({
    appUrl: getAppBaseUrl(),
    vercelEnv: process.env.VERCEL_ENV,
  });
}

/**
 * The environment for a request: from its URL, and for a host the app does
 * not name (a Space on its own domain), the deployment's environment.
 */
export function requestMatrixEnvironment(requestUrl: string): Environment {
  return determineEnvironmentWithFallback(
    requestUrl,
    preferredMatrixEnvironment(),
  );
}
