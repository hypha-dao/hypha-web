'use client';

import { useEffect, useState } from 'react';

import {
  bootSpaceDisplayName,
  bootSpaceLogoForSplash,
  readBootSpaceBrand,
  writeBootSpaceBrand,
  type BootSpaceBrand,
} from '@web/components/boot-space-brand';
import { cn } from '@hypha-platform/ui-utils';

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

function SpaceMonogram({
  label,
  loading,
}: {
  label: string;
  loading?: boolean;
}) {
  const letter = label.trim().charAt(0).toUpperCase() || '·';
  return (
    <span
      className={cn(
        'flex size-[88px] items-center justify-center rounded-full',
        'bg-foreground/[0.06] text-[28px] font-medium tracking-[0.04em] text-foreground/85',
        'ring-1 ring-foreground/14',
        loading && 'animate-pulse',
      )}
      aria-hidden
    >
      {letter}
    </span>
  );
}

/**
 * Space splash — circular space logo. Uses the cached brand first, then a
 * quiet fetch if this visit is the first time we have seen the slug.
 * Never paints the legacy Hypha placeholder glyph.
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
  const [logoFailed, setLogoFailed] = useState(false);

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
  }, [onBrand, slug]);

  useEffect(() => {
    setLogoFailed(false);
  }, [brand?.logoUrl]);

  const displayName = bootSpaceDisplayName(brand?.title, slug);
  const logoSrc = bootSpaceLogoForSplash(brand?.logoUrl);
  const showLogo = Boolean(logoSrc && !logoFailed);

  return (
    <div className="relative flex size-[112px] items-center justify-center">
      <span
        className="pointer-events-none absolute inset-[-28%] rounded-full bg-foreground/[0.05] blur-2xl"
        aria-hidden
      />
      <span
        className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-foreground/[0.08]"
        aria-hidden
      />
      {showLogo && logoSrc ? (
        <img
          src={logoSrc}
          alt=""
          width={88}
          height={88}
          onError={() => setLogoFailed(true)}
          className={cn(
            'relative size-[88px] rounded-full object-cover',
            'ring-1 ring-foreground/16 shadow-[0_0_48px_-12px] shadow-foreground/25',
          )}
        />
      ) : (
        <SpaceMonogram label={displayName} loading={!brand} />
      )}
    </div>
  );
}
