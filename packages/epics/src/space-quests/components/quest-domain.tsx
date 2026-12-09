'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  DEFAULT_SIGNAL_WORKFLOW,
  resolveEffectiveBoard,
  useSignalWorkflow,
} from '@hypha-platform/core/client';
import { useAuthentication } from '@hypha-platform/authentication';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import {
  questDomainChoices,
  questDomainDotClass,
} from '../utils/quest-board-groups';
import { patchSpaceQuestRequest } from '../hooks/use-space-quests';

function DomainMark({
  name,
  color,
  className,
}: {
  name: string;
  color?: string | null;
  className?: string;
}) {
  return (
    <span
      data-testid="quest-domain-mark"
      className={cn(
        'inline-flex min-w-0 items-center gap-1.5 text-1 text-muted-foreground',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'size-2 shrink-0 rounded-full',
          questDomainDotClass(color),
        )}
      />
      <span className="truncate">{name}</span>
    </span>
  );
}

/**
 * Domain on a quest. Members who can edit get a dropdown like signals;
 * everyone else sees the colored dot and name.
 */
export function QuestDomainControl({
  spaceSlug,
  questSlug,
  domain,
  editable,
  refresh,
  appearance = 'quiet',
  className,
}: {
  spaceSlug: string;
  questSlug?: string | null;
  domain?: string | null;
  editable: boolean;
  refresh?: () => Promise<unknown>;
  appearance?: 'field' | 'quiet';
  className?: string;
}) {
  const t = useTranslations('SpaceQuests');
  const { getAccessToken } = useAuthentication();
  const { workflow } = useSignalWorkflow(spaceSlug);
  const [saving, setSaving] = useState(false);
  const [optimistic, setOptimistic] = useState<string | null>(null);

  useEffect(() => {
    setOptimistic(null);
  }, [domain, questSlug]);

  const choices = questDomainChoices(workflow);
  if (choices.length === 0) return null;

  const shown = optimistic ?? domain;
  const slug = resolveEffectiveBoard(
    shown,
    workflow ?? DEFAULT_SIGNAL_WORKFLOW,
  );
  const selected =
    choices.find((choice) => choice.slug === slug) ?? choices[0] ?? null;
  if (!selected) return null;

  const canEdit = editable && Boolean(questSlug?.trim());
  if (!canEdit) {
    return (
      <DomainMark
        name={selected.name}
        color={selected.color}
        className={className}
      />
    );
  }

  return (
    <div
      className="relative z-10"
      data-testid="quest-domain-control"
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <Select
        value={selected.slug}
        disabled={saving}
        onValueChange={(next) => {
          const questSlugTrimmed = questSlug?.trim();
          if (!questSlugTrimmed || next === selected.slug) return;
          const previous = shown ?? null;
          setOptimistic(next);
          setSaving(true);
          void patchSpaceQuestRequest({
            spaceSlug,
            questSlug: questSlugTrimmed,
            patch: { domain: next },
            getAccessToken,
          })
            .then(async () => {
              try {
                await refresh?.();
              } catch {
                // Domain is already saved. A failed refresh must not restore the previous one.
              }
            })
            .catch(() => {
              setOptimistic(previous);
            })
            .finally(() => setSaving(false));
        }}
      >
        <SelectTrigger
          aria-label={t('domain')}
          data-testid="quest-domain-select"
          className={cn(
            'rounded-none',
            appearance === 'quiet'
              ? 'h-7 w-auto gap-1.5 border-transparent bg-transparent px-1.5 text-1 shadow-none hover:bg-foreground/5'
              : 'h-10',
            className,
          )}
        >
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <span
              aria-hidden
              className={cn(
                'size-2 shrink-0 rounded-full',
                questDomainDotClass(selected.color),
              )}
            />
            <SelectValue />
          </span>
        </SelectTrigger>
        <SelectContent className="rounded-none">
          {choices.map((choice) => (
            <SelectItem key={choice.slug} value={choice.slug}>
              <span className="inline-flex items-center gap-2">
                <span
                  aria-hidden
                  className={cn(
                    'size-2 shrink-0 rounded-full',
                    questDomainDotClass(choice.color),
                  )}
                />
                {choice.name}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
