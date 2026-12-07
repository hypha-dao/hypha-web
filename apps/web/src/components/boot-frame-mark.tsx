'use client';

import { useEffect, useState } from 'react';

import {
  readBootSpaceBrand,
  writeBootSpaceBrand,
  type BootSpaceBrand,
} from '@web/components/boot-space-brand';

const DEFAULT_SPACE_AVATAR = '/placeholder/space-avatar-image.svg';

/** Root splash — Hypha wordmark. Follows light/dark via `.dark` on html. */
export function BootRootMark() {
  return (
    <>
      <img
        src="/brand/hypha-logo-black.png"
        alt=""
        width={132}
        height={36}
        className="h-auto w-[132px] dark:hidden"
      />
      <img
        src="/brand/hypha-logo-white.png"
        alt=""
        width={132}
        height={36}
        className="hidden h-auto w-[132px] dark:block"
      />
    </>
  );
}

/**
 * Space splash — circular space logo. Uses the cached brand first, then a
 * quiet fetch if this visit is the first time we have seen the slug.
 */
export function BootSpaceMark({
  slug,
  onBrand,
}: {
  slug: string;
  onBrand?: (brand: BootSpaceBrand | null) => void;
}) {
  const [brand, setBrand] = useState<BootSpaceBrand | null>(() =>
    readBootSpaceBrand(slug),
  );

  useEffect(() => {
    const cached = readBootSpaceBrand(slug);
    if (cached) {
      setBrand(cached);
      onBrand?.(cached);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(
          `/api/v1/spaces/${encodeURIComponent(slug)}`,
          { signal: controller.signal },
        );
        if (!response.ok) return;
        const data = (await response.json()) as {
          title?: string | null;
          logoUrl?: string | null;
        };
        const next: BootSpaceBrand = {
          slug,
          title: data.title?.trim() || slug,
          logoUrl: data.logoUrl?.trim() || DEFAULT_SPACE_AVATAR,
        };
        if (cancelled) return;
        writeBootSpaceBrand(next);
        setBrand(next);
        onBrand?.(next);
      } catch {
        if (!cancelled) onBrand?.(null);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [onBrand, slug]);

  const src = brand?.logoUrl?.trim() || DEFAULT_SPACE_AVATAR;

  return (
    <img
      src={src}
      alt=""
      width={72}
      height={72}
      className="size-[72px] rounded-full object-cover ring-1 ring-foreground/12"
    />
  );
}
