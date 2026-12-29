'use client';

import { useEffect } from 'react';
import { PersonAvatar } from '../../people/components/person-avatar';
import { cn } from '@hypha-platform/ui-utils';

import { useResolvedMentionCandidateLabel } from './use-resolved-mention-candidate-label';

export type MentionCandidateRowProps = {
  matrixUserId: string;
  matrixFallbackLabel: string;
  matrixFallbackAvatarUrl?: string;
  /** When set (space roster row), fetch Person directly — skips Matrix→Privy link query. */
  privySub?: string;
  /** See {@link MentionPickCandidate}. */
  profileLoaded?: boolean;
  profilePending?: boolean;
  isActive: boolean;
  className?: string;
  /** Legacy: no resolved Hypha name. Prefer {@link onPickResolved}. */
  onPick?: () => void;
  /**
   * Called with the same display string shown in the row (Hypha Person name when resolved).
   * Use this for the composer token so it matches the dropdown.
   */
  onPickResolved?: (resolvedDisplayForComposer: string) => void;
  /** Report the name shown in the row so `@` search can match it. */
  onLabelResolved?: (matrixUserId: string, label: string) => void;
};

/**
 * Single `@` picker row: prefer Hypha profile name (same as Members tab) when we can resolve
 * `matrix_user_links` → Privy sub → Person.
 */
export function HumanChatMentionCandidateRow({
  matrixUserId,
  matrixFallbackLabel,
  matrixFallbackAvatarUrl,
  privySub,
  profileLoaded,
  profilePending,
  isActive,
  className,
  onPick,
  onPickResolved,
  onLabelResolved,
}: MentionCandidateRowProps) {
  const {
    resolvedLabel: resolvedName,
    busy,
    avatarUrl,
    pickDisabled,
  } = useResolvedMentionCandidateLabel({
    userId: matrixUserId,
    displayLabel: matrixFallbackLabel,
    privySub,
    profileLoaded,
    profilePending,
  });

  useEffect(() => {
    const name = resolvedName.trim();
    if (!name || !matrixUserId) return;
    onLabelResolved?.(matrixUserId, name);
  }, [matrixUserId, onLabelResolved, resolvedName]);

  const avatarSrc = avatarUrl?.trim() || matrixFallbackAvatarUrl || undefined;

  const handleClick = () => {
    if (onPickResolved) {
      onPickResolved(resolvedName);
    } else {
      onPick?.();
    }
  };

  return (
    <button
      type="button"
      role="option"
      aria-selected={isActive}
      aria-busy={busy || undefined}
      title={resolvedName}
      disabled={pickDisabled}
      className={cn(
        'flex w-full min-w-0 items-center justify-start gap-2.5 rounded-sm px-2 py-1.5 text-left text-sm',
        pickDisabled && 'opacity-70',
        isActive ? 'bg-muted text-foreground' : 'hover:bg-muted/80',
        className,
      )}
      onMouseDown={(ev) => ev.preventDefault()}
      onClick={handleClick}
    >
      <PersonAvatar
        avatarSrc={avatarSrc}
        userName={resolvedName}
        size="sm"
        className="shrink-0 rounded-full"
        isLoading={busy && !avatarSrc}
        matrixUserId={matrixUserId}
      />
      <span className="min-w-0 flex-1 truncate text-left font-medium leading-snug">
        {resolvedName}
      </span>
    </button>
  );
}
