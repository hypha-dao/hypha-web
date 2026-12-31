'use client';

import {
  isAiOrigin,
  type CoreContributorUpdateRecord,
} from '@hypha-platform/core/client';
import { ArrowUpRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { PersonAvatar } from '../../people/components/person-avatar';

function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function CoreContributorActivityCard({
  update,
}: {
  update: CoreContributorUpdateRecord;
}) {
  const t = useTranslations('CoreContributor');

  return (
    <div
      className="flex items-start gap-2.5 px-3 py-3"
      data-testid="core-contributor-activity-card"
    >
      <span data-testid="core-contributor-activity-avatar" className="shrink-0">
        <PersonAvatar
          avatarSrc={update.authorAvatarUrl?.trim() || undefined}
          userName={update.authorName}
          size="sm"
          shape="circle"
          showPresence={false}
          personId={update.authorPersonId ?? undefined}
        />
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] font-semibold text-foreground">
            {update.authorName}
          </span>
          {isAiOrigin(update.origin) ? (
            <span
              className="text-[11px] text-[#4b4bff]"
              data-testid="core-contributor-activity-ai-label"
            >
              ✦ {t('activity.aiAgent')}
            </span>
          ) : null}
          <span className="ml-auto text-[11px] text-neutral-11">
            {formatClock(update.createdAt)}
          </span>
        </div>
        <p className="min-w-0 text-[13px] text-foreground">{update.text}</p>
        {update.links.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {update.links.map((link, idx) => (
              <a
                key={`${link.url}-${idx}`}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 border border-border px-2 py-0.5 text-[11px] font-medium text-foreground hover:bg-neutral-3"
              >
                {link.label}
                <ArrowUpRight className="size-3" aria-hidden />
              </a>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
