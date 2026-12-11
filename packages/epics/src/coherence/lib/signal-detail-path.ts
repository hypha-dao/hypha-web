import { signalPath } from '@hypha-platform/core/client';

/** Signal detail route. The page opens the discussion on arrival. */
export function signalDetailPath(
  lang: string,
  spaceSlug: string,
  signalSlug: string,
): string {
  return signalPath(lang, spaceSlug, signalSlug);
}
