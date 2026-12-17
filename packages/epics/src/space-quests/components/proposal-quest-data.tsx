'use client';

import {
  parseQuestProposalFromDescription,
  questHtmlHasVisibleText,
  spaceQuestDetailHref,
  type QuestRecord,
} from '@hypha-platform/core/client';
import { Button } from '@hypha-platform/ui';
import { ArrowRight } from 'lucide-react';
import Link from 'next/link';
import { useLocale } from 'next-intl';
import { useMemo, useRef } from 'react';
import { useSpaceQuests } from '../hooks/use-space-quests';
import { QuestSectionMarkdown } from './quest-section-markdown';

/** Wait for the first settled overview only — later SWR polls must not flicker. */
export function isEmbeddedQuestPending({
  questSlug,
  matched,
  overviewSettledOnce,
}: {
  questSlug?: string | null;
  matched: boolean;
  overviewSettledOnce: boolean;
}): boolean {
  return Boolean(questSlug && !matched && !overviewSettledOnce);
}

export function matchQuestForProposal(
  quests: readonly Pick<
    QuestRecord,
    'slug' | 'proposalDocumentId' | 'chatRoomId'
  >[],
  documentId?: number,
  embeddedSlug?: string | null,
) {
  if (documentId != null) {
    const byDoc = quests.find((q) => q.proposalDocumentId === documentId);
    if (byDoc) return byDoc;
  }
  // The embedded slug only counts while that quest is not linked elsewhere.
  if (embeddedSlug) {
    return (
      quests.find(
        (q) => q.slug === embeddedSlug && q.proposalDocumentId == null,
      ) ?? null
    );
  }
  return null;
}

/**
 * Quest overlays share the quest Matrix room. Prefer that id over a document
 * room so a leftover proposal-type room cannot hide the draft thread. Until
 * the quest list has settled — including while an embedded quest slug has
 * not matched yet — ignore the document room so the overlay cannot lazy-create
 * a second empty Proposal room. Once both the document and the quest list
 * have settled with no room, resolve empty so one room can be created.
 */
export function questProposalDiscussionRoom({
  documentChatRoomId,
  documentResolved,
  questsLoading,
  questChatRoomId,
  embeddedQuestPending = false,
}: {
  documentChatRoomId?: string | null;
  documentResolved: boolean;
  questsLoading: boolean;
  questChatRoomId?: string | null;
  /** True while the proposal names a quest that is not in the list yet. */
  embeddedQuestPending?: boolean;
}): { chatRoomId: string | null; chatRoomResolved: boolean } {
  const fromDocument = documentChatRoomId?.trim() || null;
  const fromQuest = questChatRoomId?.trim() || null;
  const waiting = questsLoading || embeddedQuestPending;
  const chatRoomId = fromQuest || (waiting ? null : fromDocument);
  return {
    chatRoomId,
    chatRoomResolved: Boolean(chatRoomId) || (documentResolved && !waiting),
  };
}

export function useQuestProposalDiscussionRoom({
  enabled,
  spaceSlug,
  documentId,
  content,
  documentChatRoomId,
  documentResolved = false,
}: {
  enabled: boolean;
  spaceSlug: string;
  documentId?: number;
  content?: string;
  documentChatRoomId?: string | null;
  documentResolved?: boolean;
}): { chatRoomId: string | null; chatRoomResolved: boolean } {
  const { overview, isLoading, error, authLoading, isValidating } =
    useSpaceQuests(enabled ? spaceSlug : undefined);
  const parsed = useMemo(
    () => (enabled ? parseQuestProposalFromDescription(content) : null),
    [content, enabled],
  );
  const quest = useMemo(
    () =>
      enabled
        ? matchQuestForProposal(
            overview?.quests ?? [],
            documentId,
            parsed?.questSlug,
          )
        : null,
    [documentId, enabled, overview?.quests, parsed?.questSlug],
  );
  const overviewSettledOnceRef = useRef(false);
  const listSettling = isLoading || authLoading || (!overview && !error);
  if ((overview || error) && !listSettling && !isValidating) {
    overviewSettledOnceRef.current = true;
  }
  if (!enabled) {
    const chatRoomId = documentChatRoomId?.trim() || null;
    return { chatRoomId, chatRoomResolved: documentResolved };
  }
  const embeddedQuestPending = isEmbeddedQuestPending({
    questSlug: parsed?.questSlug,
    matched: Boolean(quest),
    overviewSettledOnce: overviewSettledOnceRef.current,
  });
  return questProposalDiscussionRoom({
    documentChatRoomId,
    documentResolved,
    questsLoading: listSettling,
    questChatRoomId: quest?.chatRoomId,
    embeddedQuestPending,
  });
}

export function ProposalQuestOverviewLink({
  spaceSlug,
  documentId,
  content,
}: {
  spaceSlug: string;
  documentId?: number;
  content?: string;
}) {
  const locale = useLocale();
  const { overview } = useSpaceQuests(spaceSlug);
  const parsed = useMemo(
    () => parseQuestProposalFromDescription(content),
    [content],
  );

  const matchedQuest = useMemo(
    () =>
      matchQuestForProposal(
        overview?.quests ?? [],
        documentId,
        parsed?.questSlug,
      ),
    [documentId, overview?.quests, parsed?.questSlug],
  );

  if (!matchedQuest) return null;

  const overviewHref = spaceQuestDetailHref(
    locale,
    spaceSlug,
    matchedQuest.slug,
  );

  return (
    <div
      className="flex flex-wrap items-center gap-3"
      data-testid="quest-proposal-overview-link-row"
    >
      <Button
        asChild
        variant="outline"
        colorVariant="neutral"
        className="gap-2 rounded-none"
      >
        <Link href={overviewHref}>
          <span>VIEW QUEST OVERVIEW</span>
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </Button>
      <p className="min-w-0 flex-1 text-[11px] text-neutral-11">
        See milestones, participants, and more on the quest page.
      </p>
    </div>
  );
}

/**
 * Quest body inside the shared proposal panel (`proposal-detail`).
 * Other proposals show one prose description there. The stored quest
 * description still holds the full payload for voting and sync; this
 * view shows only the goal, using the same safe markdown renderer as
 * the quest page. Scope, success, milestones, members, and rewards
 * stay on that page, behind the overview link.
 */
export function ProposalQuestData({
  content,
}: {
  /** Proposal title. The panel header already shows it. */
  title?: string;
  content?: string;
}) {
  const parsed = useMemo(
    () => parseQuestProposalFromDescription(content),
    [content],
  );
  const goal = parsed?.goal ?? '';
  if (!questHtmlHasVisibleText(goal)) return null;

  return (
    <section
      className="flex min-w-0 flex-col gap-1"
      data-testid="quest-proposal-structured-body"
    >
      <h2 className="text-1 uppercase tracking-wide text-neutral-10">Goal</h2>
      <div className="max-h-64 min-w-0 overflow-y-auto">
        <QuestSectionMarkdown markdown={goal} empty="" />
      </div>
    </section>
  );
}
