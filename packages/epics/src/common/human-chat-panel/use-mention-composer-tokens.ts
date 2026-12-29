'use client';

import { useCallback, useMemo, useState } from 'react';

import type { ChatMentionCandidate } from './human-chat-panel-chat-bar';
import { sanitizeMentionDisplayLabel } from './human-chat-display-mention';
import { shortenMatrixIdForDisplay } from './matrix-room-member-display';

/** Sanitized labels shared by multiple members need a disambiguated composer token + map key. */
function computeDuplicateSanitizedDisplayKeys(
  mentionLabelByUserId: ReadonlyMap<string, string>,
): Set<string> {
  const counts = new Map<string, number>();
  for (const label of mentionLabelByUserId.values()) {
    const key = sanitizeMentionDisplayLabel(label);
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const duplicateKeys = new Set<string>();
  for (const [key, count] of counts) {
    if (count > 1) duplicateKeys.add(key);
  }
  return duplicateKeys;
}

function disambiguatedMentionTokenKey(
  userId: string,
  displayLabel: string,
  duplicateKeys: ReadonlySet<string>,
): string {
  let key = sanitizeMentionDisplayLabel(displayLabel);
  if (!key) return '';
  if (!duplicateKeys.has(key)) return key;
  const stem = shortenMatrixIdForDisplay(userId).replace(/^@/, '').trim();
  const short =
    stem.length <= 26 ? stem : `${stem.slice(0, 12)}...${stem.slice(-8)}`;
  const stableSuffix = userId.replace(/^@/, '').trim().slice(-10);
  key = sanitizeMentionDisplayLabel(
    `${displayLabel} (${short}-${stableSuffix})`,
  );
  if (!key) return sanitizeMentionDisplayLabel(userId);
  return key;
}

/**
 * Composer `@Name` tokens and the map that turns them back into Matrix ids on send.
 *
 * Labels change while a message is being written (a profile loads, someone else
 * is picked under the same name), so every inserted token stays bound to the
 * person it was inserted for instead of being derived again from current labels.
 */
export function useMentionComposerTokens(
  mentionCandidates: readonly ChatMentionCandidate[],
) {
  /** Latest picked name per person. */
  const [pickedLabels, setPickedLabels] = useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  /** Every inserted token key and the person it was inserted for. */
  const [insertedTokens, setInsertedTokens] = useState<
    ReadonlyMap<string, string>
  >(() => new Map());

  const mentionLabelByUserId = useMemo(
    () =>
      new Map(
        mentionCandidates.map((candidate) => [
          candidate.userId,
          pickedLabels.get(candidate.userId) ?? candidate.displayLabel,
        ]),
      ),
    [mentionCandidates, pickedLabels],
  );

  /** Sanitized token label -> MXID for converting composer tokens before Matrix send. */
  const mentionSanitizedLabelToUserId = useMemo(() => {
    const duplicateKeys =
      computeDuplicateSanitizedDisplayKeys(mentionLabelByUserId);
    const mapped = new Map<string, string>();
    for (const [userId, label] of mentionLabelByUserId) {
      const key = disambiguatedMentionTokenKey(userId, label, duplicateKeys);
      if (key) mapped.set(key, userId);
    }
    for (const [key, userId] of insertedTokens) mapped.set(key, userId);
    return mapped;
  }, [insertedTokens, mentionLabelByUserId]);

  const getMentionComposerLabel = useCallback(
    (member: ChatMentionCandidate, resolvedComposerLabel?: string) => {
      const label = resolvedComposerLabel?.trim() || member.displayLabel;
      const effectiveLabels = new Map(mentionLabelByUserId);
      effectiveLabels.set(member.userId, label);
      const takenKeys = computeDuplicateSanitizedDisplayKeys(effectiveLabels);
      for (const [key, userId] of insertedTokens) {
        if (userId !== member.userId) takenKeys.add(key);
      }
      const key =
        disambiguatedMentionTokenKey(member.userId, label, takenKeys) || label;
      // Shortened ids can match for two people on one homeserver.
      let uniqueKey = key;
      for (let n = 2; takenKeys.has(uniqueKey); n += 1) {
        uniqueKey = `${key}-${n}`;
      }
      return uniqueKey;
    },
    [insertedTokens, mentionLabelByUserId],
  );

  const rememberPickedMention = useCallback(
    (userId: string, displayLabel: string, tokenLabel: string) => {
      const label = displayLabel.trim();
      if (label) {
        setPickedLabels((prev) =>
          prev.get(userId) === label ? prev : new Map(prev).set(userId, label),
        );
      }
      const key = sanitizeMentionDisplayLabel(tokenLabel);
      if (key) {
        setInsertedTokens((prev) =>
          prev.get(key) === userId ? prev : new Map(prev).set(key, userId),
        );
      }
    },
    [],
  );

  return {
    mentionLabelByUserId,
    mentionSanitizedLabelToUserId,
    getMentionComposerLabel,
    rememberPickedMention,
  };
}
