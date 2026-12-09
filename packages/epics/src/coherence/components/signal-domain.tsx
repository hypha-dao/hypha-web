'use client';

import React from 'react';
import { useTranslations } from 'next-intl';
import {
  applyPendingCoherenceTaskPatch,
  clearPendingCoherenceTaskPatch,
  resolveEffectiveBoard,
  setPendingCoherenceTaskPatch,
  usePatchCoherenceTask,
  useSignalWorkflow,
  type SignalBoardDefinition,
  type SignalWorkflowConfig,
} from '@hypha-platform/core/client';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

const DOMAIN_DOT: Record<string, string> = {
  neutral: 'bg-neutral-9',
  accent: 'bg-domain-blue',
  warn: 'bg-warning-9',
  warning: 'bg-warning-9',
  success: 'bg-success-9',
  error: 'bg-error-9',
  sky: 'bg-domain-sky',
  teal: 'bg-domain-teal',
  indigo: 'bg-domain-indigo',
  purple: 'bg-domain-purple',
  pink: 'bg-domain-pink',
  orange: 'bg-domain-orange',
};

/** Solid epic-style dot for a configured domain color. */
export function domainDotClass(color?: string | null): string {
  const key = color?.trim().toLowerCase() ?? 'neutral';
  return DOMAIN_DOT[key] ?? DOMAIN_DOT.neutral!;
}

export function SignalDomainDot({
  color,
  className,
}: {
  color?: string | null;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      data-testid="signal-domain-dot"
      data-domain-color={color?.trim().toLowerCase() || 'neutral'}
      className={cn(
        'size-2 shrink-0 rounded-full',
        domainDotClass(color),
        className,
      )}
    />
  );
}

/** Active domains, plus the signal's current domain when it has been archived. */
export function domainBoardChoices(
  workflow: SignalWorkflowConfig,
  current: string | null | undefined,
): SignalBoardDefinition[] {
  const active = workflow.boards
    .filter((board) => !board.archived)
    .sort((a, b) => a.position - b.position);
  const currentSlug = current?.trim();
  if (!currentSlug || active.some((board) => board.slug === currentSlug)) {
    return active;
  }
  const archived = workflow.boards.find((board) => board.slug === currentSlug);
  return archived ? [...active, archived] : active;
}

/** The board the picker shows. An archived board already on the signal stays selected. */
export function selectedDomainSlug(
  board: string | null | undefined,
  workflow: SignalWorkflowConfig,
): string {
  const stored = board?.trim();
  if (
    stored &&
    domainBoardChoices(workflow, stored).some((item) => item.slug === stored)
  ) {
    return stored;
  }
  return resolveEffectiveBoard(board, workflow);
}

export function SignalDomainMark({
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
      data-testid="signal-domain"
      className={cn(
        'inline-flex min-w-0 items-center gap-1.5 text-1 text-muted-foreground',
        className,
      )}
    >
      <SignalDomainDot color={color} />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** Compact domain choices for a form. One card is selected. */
export function SignalDomainCards({
  value,
  boards,
  onChange,
  disabled,
  ariaLabel,
}: {
  value: string;
  boards: readonly SignalBoardDefinition[];
  onChange: (slug: string) => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  const groupRef = React.useRef<HTMLDivElement>(null);
  if (boards.length === 0) return null;
  const selected =
    boards.find((board) => board.slug === value)?.slug ?? boards[0]?.slug;

  const moveSelection = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (disabled) return;
    const key = event.key;
    if (
      key !== 'ArrowRight' &&
      key !== 'ArrowDown' &&
      key !== 'ArrowLeft' &&
      key !== 'ArrowUp' &&
      key !== 'Home' &&
      key !== 'End'
    ) {
      return;
    }
    event.preventDefault();
    const last = boards.length - 1;
    const nextIndex =
      key === 'Home'
        ? 0
        : key === 'End'
        ? last
        : key === 'ArrowRight' || key === 'ArrowDown'
        ? (index + 1) % boards.length
        : (index - 1 + boards.length) % boards.length;
    const next = boards[nextIndex];
    if (!next) return;
    onChange(next.slug);
    groupRef.current
      ?.querySelectorAll<HTMLButtonElement>('button')
      [nextIndex]?.focus();
  };

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={ariaLabel}
      data-testid="signal-domain-cards"
      className="flex flex-wrap gap-2"
    >
      {boards.map((board, index) => {
        const active = board.slug === selected;
        return (
          <button
            key={board.slug}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={disabled || !active ? -1 : 0}
            disabled={disabled}
            data-testid={`signal-domain-card-${board.slug}`}
            onClick={() => onChange(board.slug)}
            onKeyDown={(event) => moveSelection(event, index)}
            className={cn(
              'inline-flex h-8 min-w-0 items-center gap-1.5 border px-2.5 text-1 leading-none',
              'disabled:pointer-events-none disabled:opacity-50',
              active
                ? 'border-foreground bg-foreground text-background'
                : 'border-border bg-transparent text-foreground hover:border-foreground/40',
            )}
          >
            <SignalDomainDot
              color={board.color}
              className={active ? 'ring-1 ring-background' : undefined}
            />
            <span className="truncate">{board.name}</span>
          </button>
        );
      })}
    </div>
  );
}

export function SignalDomainSelect({
  value,
  boards,
  onChange,
  disabled,
  appearance = 'field',
  className,
  ariaLabel,
}: {
  value: string;
  boards: readonly SignalBoardDefinition[];
  onChange: (slug: string) => void;
  disabled?: boolean;
  appearance?: 'field' | 'quiet';
  className?: string;
  ariaLabel: string;
}) {
  const selected = boards.find((board) => board.slug === value) ?? boards[0];
  if (!selected) return null;

  return (
    <Select value={selected.slug} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger
        aria-label={ariaLabel}
        data-testid="signal-domain"
        className={cn(
          'rounded-none',
          appearance === 'quiet'
            ? 'h-7 w-auto max-w-full min-w-0 gap-1.5 border-transparent bg-transparent px-1.5 text-1 shadow-none hover:bg-foreground/5 [&>span]:min-w-0 [&>span]:truncate'
            : 'h-10',
          className,
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5 overflow-hidden">
          <SignalDomainDot color={selected.color} />
          <SelectValue />
        </span>
      </SelectTrigger>
      <SelectContent className="rounded-none">
        {boards.map((board) => (
          <SelectItem key={board.slug} value={board.slug}>
            <span className="inline-flex items-center gap-2">
              <SignalDomainDot color={board.color} />
              {board.name}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Domain on a signal. Members get a dropdown; everyone else sees the colored dot and name.
 */
export function SignalDomainControl({
  spaceSlug,
  signalSlug,
  board,
  editable,
  refresh,
  appearance = 'quiet',
  className,
}: {
  spaceSlug: string;
  signalSlug?: string | null;
  board?: string | null;
  editable: boolean;
  refresh?: () => Promise<unknown>;
  appearance?: 'field' | 'quiet';
  className?: string;
}) {
  const t = useTranslations('CoherenceTab');
  const { workflow } = useSignalWorkflow(spaceSlug);
  const { patchTask } = usePatchCoherenceTask(spaceSlug);
  const [saving, setSaving] = React.useState(false);
  // Local optimistic board so existing null/legacy rows still show the pick
  // immediately, without waiting on the list merge (which crashed the Select
  // when a full refresh remounted the card mid-update).
  const [optimistic, setOptimistic] = React.useState<string | null>(null);

  React.useEffect(() => {
    setOptimistic(null);
  }, [board, signalSlug]);

  if (!workflow) return null;
  const shown = optimistic ?? board;
  const slug = selectedDomainSlug(shown, workflow);
  const selected = workflow.boards.find((item) => item.slug === slug) ?? null;
  const choices = domainBoardChoices(workflow, shown);
  if (!selected || choices.length === 0) return null;

  const canEdit = editable && Boolean(signalSlug?.trim());
  if (!canEdit) {
    return (
      <SignalDomainMark
        name={selected.name}
        color={selected.color}
        className={className}
      />
    );
  }

  return (
    <div
      className={cn('relative z-10 min-w-0 max-w-full', className)}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <SignalDomainSelect
        value={selected.slug}
        boards={choices}
        disabled={saving}
        appearance={appearance}
        ariaLabel={t('signalFormBoard')}
        onChange={(next) => {
          const signalSlugTrimmed = signalSlug?.trim();
          if (!signalSlugTrimmed || next === selected.slug) return;
          const previous = shown ?? null;
          setOptimistic(next);
          setSaving(true);
          applyPendingCoherenceTaskPatch(spaceSlug, signalSlugTrimmed, {
            board: next,
          });
          void patchTask({ slug: signalSlugTrimmed, board: next })
            .then(async (updated) => {
              const confirmedUpdatedAtMs =
                updated.updatedAt instanceof Date
                  ? updated.updatedAt.getTime()
                  : new Date(updated.updatedAt).getTime();
              setPendingCoherenceTaskPatch(spaceSlug, signalSlugTrimmed, {
                board: next,
                confirmedUpdatedAtMs,
              });
              try {
                await refresh?.();
              } catch {
                // Board is already saved. A failed refresh must not restore the previous one.
              }
            })
            .catch(() => {
              setOptimistic(previous);
              clearPendingCoherenceTaskPatch(spaceSlug, signalSlugTrimmed);
              applyPendingCoherenceTaskPatch(spaceSlug, signalSlugTrimmed, {
                board: previous,
              });
            })
            .finally(() => setSaving(false));
        }}
      />
    </div>
  );
}
