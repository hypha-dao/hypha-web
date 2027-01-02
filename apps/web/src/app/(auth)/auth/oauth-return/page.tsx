import { OAuthReturnClient } from './oauth-return-client';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Hypha' };

/**
 * Where a sign-in coming back from a provider (Google, ...) lands: see
 * `src/lib/oauth-return-route.ts`. Under the auth layout on purpose: Privy,
 * the theme and nothing of the app (no chat engine, no panels, no header, no
 * message catalog). Answers on every host: it must be on the origin the
 * sign-in started from, where Privy kept its state.
 */
export default function OAuthReturnPage() {
  return <OAuthReturnClient />;
}
