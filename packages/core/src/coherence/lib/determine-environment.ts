import { Environment } from '../types';

export function determineEnvironment(url: string): Environment | undefined {
  if (!url) {
    return undefined;
  }

  let hostname: string;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return undefined;
  }

  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    return Environment.DEVELOPMENT;
  }
  if (hostname.endsWith('.vercel.app')) {
    return Environment.PREVIEW;
  }
  if (hostname === 'hypha.earth' || hostname.endsWith('.hypha.earth')) {
    return Environment.PRODUCTION;
  }

  return undefined;
}

/**
 * The environment a deployment runs as: from its app URL when that names a
 * known host, then from Vercel's environment name, else development.
 */
export function deploymentEnvironment({
  appUrl,
  vercelEnv,
}: {
  appUrl?: string | null;
  vercelEnv?: string | null;
}): Environment {
  const fromUrl = appUrl ? determineEnvironment(appUrl.trim()) : undefined;
  if (fromUrl) return fromUrl;
  const vercel = vercelEnv?.trim();
  if (vercel === 'production') return Environment.PRODUCTION;
  if (vercel === 'preview') return Environment.PREVIEW;
  return Environment.DEVELOPMENT;
}

/**
 * The environment for a request or page URL. A host `determineEnvironment`
 * does not name (a Space shown on its own domain) takes the deployment's
 * environment, so a visitor there resolves the same records as on the app.
 */
export function determineEnvironmentWithFallback(
  url: string,
  fallback: Environment,
): Environment {
  return determineEnvironment(url) ?? fallback;
}

/**
 * The environment for the current page in the browser. The deployment values
 * are inlined at build time (`NEXT_PUBLIC_APP_URL`, and `NEXT_PUBLIC_VERCEL_ENV`
 * from `next.config.ts`). Undefined on the server.
 */
export function browserEnvironment(): Environment | undefined {
  if (typeof window === 'undefined') return undefined;
  return determineEnvironmentWithFallback(
    window.location.href,
    deploymentEnvironment({
      appUrl: process.env.NEXT_PUBLIC_APP_URL,
      vercelEnv: process.env.NEXT_PUBLIC_VERCEL_ENV,
    }),
  );
}
