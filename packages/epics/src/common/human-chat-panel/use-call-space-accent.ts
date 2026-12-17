'use client';

import * as React from 'react';
import {
  DEFAULT_SPACE_AVATAR_IMAGE,
  DEFAULT_SPACE_LEAD_IMAGE,
  useSpaceBySlug,
} from '@hypha-platform/core/client';

import { useSpaceAccentPortalStyles } from '../../spaces/components/space-accent-portal-context';
import { isSafeImageUrl } from '../../spaces/utils/safe-image-url';
import type { SpaceAccentPortalStyles } from '../../spaces/utils/space-accent-portal-styles';
import { sampleSpaceAccentStyle } from './space-call-background';

/** The dock stays mounted between calls, so nothing else would sample again after a failed load. */
const RETRY_DELAYS_MS = [5_000, 30_000];

/** Sampled styles by slug and both image URLs. Only complete samples are stored. */
const sampledStyles = new Map<string, SpaceAccentPortalStyles>();

export function resetCallSpaceAccentCacheForTests() {
  sampledStyles.clear();
}

/** As the space page's hero does it: a space without its own image is sampled from the default. */
function imageOrDefault(url: string | null | undefined, fallback: string) {
  const trimmed = url?.trim();
  return trimmed && isSafeImageUrl(trimmed) ? trimmed : fallback;
}

/**
 * The accent style of the call's own space (#2857). The call dock is mounted outside the space
 * pages' `SpaceAccentPortalBridge`, and `:root` carries the accent of the space being browsed, so
 * neither has the right color. Without a slug, while loading, or when sampling fails, this is
 * whatever the surrounding context gives.
 */
export function useCallSpaceAccent(
  callSpaceSlug: string | null,
): SpaceAccentPortalStyles {
  const contextStyle = useSpaceAccentPortalStyles();
  const slug = callSpaceSlug?.trim() ?? '';
  const { space } = useSpaceBySlug(slug);
  const loaded = Boolean(slug && space);
  const leadImage = imageOrDefault(space?.leadImage, DEFAULT_SPACE_LEAD_IMAGE);
  const logoUrl = imageOrDefault(space?.logoUrl, DEFAULT_SPACE_AVATAR_IMAGE);
  const key = loaded ? JSON.stringify([slug, leadImage, logoUrl]) : null;

  const [latest, setLatest] = React.useState<{
    slug: string;
    style: SpaceAccentPortalStyles;
  } | null>(null);

  React.useEffect(() => {
    if (!key) return;
    const cached = sampledStyles.get(key);
    if (cached) {
      setLatest({ slug, style: cached });
      return;
    }
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const sample = (attempt: number) => {
      void sampleSpaceAccentStyle({ leadImage, logoUrl })
        .then(({ style, complete }) => {
          if (style && complete) sampledStyles.set(key, style);
          if (cancelled) return;
          if (style) setLatest({ slug, style });
          const delay = RETRY_DELAYS_MS[attempt];
          if (!complete && delay !== undefined) {
            retryTimer = setTimeout(() => sample(attempt + 1), delay);
          }
        })
        .catch(() => undefined);
    };
    sample(0);
    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
    };
  }, [key, slug, leadImage, logoUrl]);

  const cached = key ? sampledStyles.get(key) : undefined;
  if (cached) return cached;
  // While new images of the same space are sampled, keep its previous color.
  if (slug && latest?.slug === slug) return latest.style;
  return contextStyle;
}
