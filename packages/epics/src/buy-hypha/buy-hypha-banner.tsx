'use client';

import {
  DEFAULT_SPACE_AVATAR_IMAGE,
  DEFAULT_SPACE_LEAD_IMAGE,
} from '@hypha-platform/core/client';
import { Image } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import { isSafeImageUrl } from '../spaces/utils/safe-image-url';

export type InvestorPortalSpace = {
  title: string;
  description: string | null;
  leadImage: string | null;
  logoUrl: string | null;
};

function safeSrc(value: string | null | undefined, fallback: string) {
  const trimmed = value?.trim();
  if (trimmed && isSafeImageUrl(trimmed)) return trimmed;
  return fallback;
}

export function InvestorPortalBanner({
  space,
}: {
  space: InvestorPortalSpace;
}) {
  const lead = safeSrc(space.leadImage, DEFAULT_SPACE_LEAD_IMAGE);
  const logo = safeSrc(space.logoUrl, DEFAULT_SPACE_AVATAR_IMAGE);

  return (
    <section className="craft-card overflow-hidden">
      <div className="relative h-[7.5rem] w-full overflow-hidden md:h-[11.25rem]">
        <Image
          src={lead}
          alt=""
          width={960}
          height={240}
          className="h-full w-full object-cover"
        />
      </div>
      <div className="flex items-center gap-3 px-4 py-3">
        <Image
          src={logo}
          alt=""
          width={40}
          height={40}
          className="size-10 shrink-0 object-cover"
        />
        <div className="min-w-0">
          <p
            className={cn(
              'text-3 font-medium tracking-[-0.03em] text-foreground',
              '[font-family:var(--font-family-heading)]',
            )}
          >
            {space.title}
          </p>
          {space.description ? (
            <p className="mt-0.5 line-clamp-2 text-pretty text-2 leading-snug text-neutral-11">
              {space.description}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
