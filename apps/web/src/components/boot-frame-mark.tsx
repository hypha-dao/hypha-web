'use client';

import { useEffect, useLayoutEffect, useState } from 'react';

import {
  bootSpaceDisplayName,
  bootSpaceLogoForSplash,
  readBootSpaceBrand,
  writeBootSpaceBrand,
  type BootSpaceBrand,
} from '@web/components/boot-space-brand';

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

/** Quiet ring spinner while the space mark is still resolving. */
function SpaceMarkLoader() {
  return (
    <span
      className="flex size-[72px] items-center justify-center rounded-full ring-1 ring-foreground/12"
      aria-hidden
    >
      <span
        className="size-6 animate-spin rounded-full border-[1.5px] border-foreground/15 border-t-foreground/70"
        style={{ animationDuration: '0.75s' }}
      />
    </span>
  );
}

/**
 * Space splash — circular space logo. Uses the cached brand first, then a
 * quiet fetch if this visit is the first time we have seen the slug.
 * Never paints the legacy Hypha placeholder glyph or a letter monogram.
 */
export function BootSpaceMark({
  slug,
  onBrand,
  lookUp = true,
}: {
  slug: string;
  onBrand?: (brand: BootSpaceBrand | null) => void;
  /**
   * Ask the server for the mark when this browser has not seen the space.
   * Off when the frame leaves with the page HTML: the request would only
   * start as the frame goes, and the space layout saves the mark anyway.
   */
  lookUp?: boolean;
}) {
  const [brand, setBrand] = useState<BootSpaceBrand | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);

  useLayoutEffect(() => {
    const cached = readBootSpaceBrand(slug);
    if (!cached) return;
    setBrand(cached);
    onBrand?.(cached);
  }, [onBrand, slug]);

  useEffect(() => {
    const cached = readBootSpaceBrand(slug);
    if (cached) {
      setBrand(cached);
      onBrand?.(cached);
      return;
    }
    if (!lookUp) return;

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
          title: data.title?.trim() || bootSpaceDisplayName(null, slug),
          logoUrl: bootSpaceLogoForSplash(data.logoUrl) ?? '',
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
  }, [lookUp, onBrand, slug]);

  useEffect(() => {
    setLogoFailed(false);
  }, [brand?.logoUrl]);

  const logoSrc = bootSpaceLogoForSplash(brand?.logoUrl);
  const showLogo = Boolean(logoSrc && !logoFailed);

  if (showLogo && logoSrc) {
    return (
      <img
        src={logoSrc}
        alt=""
        width={72}
        height={72}
        onError={() => setLogoFailed(true)}
        className="size-[72px] rounded-full object-cover ring-1 ring-foreground/12"
      />
    );
  }

  return <SpaceMarkLoader />;
}
