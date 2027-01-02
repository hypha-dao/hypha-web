'use client';

import { useAuthentication } from '@hypha-platform/authentication';
import {
  HYPHA_ROOM_TYPES,
  officialSectionMarkdown,
  useMatrix,
  useSpaceBySlug,
  type SpaceContextSectionKey,
  type SpaceContextSectionRecord,
} from '@hypha-platform/core/client';
import { requestMatrixEngine } from '@hypha-platform/core/matrix-context';
import type { Locale } from '@hypha-platform/i18n';
import { Button, SidebarContent, SidebarHeader } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { getProposalPath } from '../../common/get-path-function';
import { HumanChatPanelHeader } from '../../common/human-chat-panel/human-chat-panel-header';
import { MatrixDiscussionThread } from '../../common/matrix-discussion-thread';
import { useCanMutateInSpace } from '../../spaces/hooks/use-can-mutate-in-space.web3.rpc';
import {
  discardSpaceContextSuggestionRequest,
  revalidateSpaceContext,
  storeSpaceContextChatRoomRequest,
  useSpaceContextSection,
} from '../hooks/use-space-context';
import { useSpaceContextSectionAgent } from '../hooks/use-space-context-section-agent';
import { useSpaceContextSectionTitle } from '../section-title';
import { useCompassEditable } from '../hooks/use-compass-editable';
import { useDiscussionEnabled } from '../../common/action-capabilities';
import { spaceContextProposeHref } from './propose-href';
import { MemoryProse } from '../../coherence/components/memory-prose';
import { sectionNotice } from './space-context-card';
import { SpaceContextDraftDialog } from './space-context-dialogs';
import {
  SpaceContextChangeBadge,
  SpaceContextStatusChip,
} from './space-context-status-chip';

function useSectionTitle(
  spaceSlug: string,
  sectionKey: SpaceContextSectionKey,
): string {
  const { detail } = useSpaceContextSection(spaceSlug, sectionKey);
  return useSpaceContextSectionTitle(
    detail?.section.sectionKey === sectionKey ? detail.section : sectionKey,
  );
}

/** A Context section inside the shared right panel, where signals and chats open. */
export function SpaceContextSidePanel({
  spaceSlug,
  sectionKey,
  readOnly = false,
  proposeHref,
  onClose,
}: {
  spaceSlug: string;
  sectionKey: SpaceContextSectionKey;
  /** As on `SpaceContextChatPanel`. */
  readOnly?: boolean;
  /** Where Submit for voting goes. Absent: the main app's create page. */
  proposeHref?: (sectionKeys: SpaceContextSectionKey[]) => string;
  onClose: () => void;
}) {
  const locale = useLocale();
  const router = useRouter();
  const { space } = useSpaceBySlug(spaceSlug);
  const { canMutate } = useCanMutateInSpace({ spaceSlug, space });
  const sectionTitle = useSectionTitle(spaceSlug, sectionKey);

  return (
    <>
      <SidebarHeader className="gap-0 bg-page-background p-0 dark:bg-background-2">
        <HumanChatPanelHeader title={sectionTitle} onBack={onClose} />
      </SidebarHeader>
      <SidebarContent className="flex min-h-0 flex-col gap-0 overflow-y-auto bg-page-background dark:bg-background-2">
        <SpaceContextSectionBody
          spaceSlug={spaceSlug}
          spaceTitle={space?.title}
          sectionKey={sectionKey}
          canMutate={canMutate}
          readOnly={readOnly}
          onClose={onClose}
          onPropose={(keys) =>
            router.push(
              proposeHref
                ? proposeHref(keys)
                : spaceContextProposeHref(locale, spaceSlug, keys),
            )
          }
        />
      </SidebarContent>
    </>
  );
}

/** Same section panel beside the cards, for layouts without the right panel. */
export function SpaceContextChatPanel({
  spaceSlug,
  spaceTitle,
  sectionKey,
  canMutate,
  readOnly = false,
  onClose,
  onPropose,
}: {
  spaceSlug: string;
  spaceTitle?: string;
  sectionKey: SpaceContextSectionKey;
  canMutate: boolean;
  /**
   * Reading only (white label): the section without its discussion, unless
   * the delivery's chat engine runs.
   */
  readOnly?: boolean;
  onClose: () => void;
  onPropose: (keys: SpaceContextSectionKey[]) => void;
}) {
  const t = useTranslations('SpaceContext');
  const sectionTitle = useSectionTitle(spaceSlug, sectionKey);
  const discussionEnabled = useDiscussionEnabled();
  const showDiscussion = !readOnly || discussionEnabled;

  return (
    <aside
      className={cn(
        'craft-card flex h-full w-full flex-col xl:w-[28rem] xl:shrink-0',
        // The height is for the discussion; reading only has none.
        showDiscussion && 'min-h-[40rem]',
      )}
    >
      <header className="flex items-start justify-between gap-3 border-b border-border/70 px-3.5 py-3">
        <div className="min-w-0">
          {showDiscussion ? (
            <p className="craft-meta">{t('chat.title')}</p>
          ) : null}
          <h2 className="mt-1 truncate text-3 font-medium [font-family:var(--font-family-heading)] tracking-[-0.03em]">
            {sectionTitle}
          </h2>
        </div>
        <Button
          type="button"
          variant="ghost"
          colorVariant="neutral"
          size="icon"
          aria-label={t('chat.close')}
          onClick={onClose}
        >
          <X className="craft-icon" strokeWidth={1.25} />
        </Button>
      </header>
      <SpaceContextSectionBody
        spaceSlug={spaceSlug}
        spaceTitle={spaceTitle}
        sectionKey={sectionKey}
        canMutate={canMutate}
        readOnly={readOnly}
        onClose={onClose}
        onPropose={onPropose}
      />
    </aside>
  );
}

function SpaceContextSectionBody({
  spaceSlug,
  spaceTitle,
  sectionKey,
  canMutate: canMutateProp,
  readOnly = false,
  onClose,
  onPropose,
}: {
  spaceSlug: string;
  spaceTitle?: string;
  sectionKey: SpaceContextSectionKey;
  canMutate: boolean;
  readOnly?: boolean;
  onClose: () => void;
  onPropose: (keys: SpaceContextSectionKey[]) => void;
}) {
  // Reading only: no edit, withdraw or propose control, unless the delivery
  // enabled `compass`; no discussion, unless its chat engine runs (the
  // section agent then answers only where agent replies are on).
  const canMutate = useCompassEditable(canMutateProp, readOnly);
  const discussionEnabled = useDiscussionEnabled();
  const showDiscussion = !readOnly || discussionEnabled;
  const t = useTranslations('SpaceContext');
  const tCoherence = useTranslations('CoherenceTab');
  const { getAccessToken } = useAuthentication();
  const { isMatrixAvailable } = useMatrix();
  // The discussion is on screen for this member: the chat session must not
  // wait out the short hold that follows a sign-in. Asked here, not in the
  // thread, which only mounts once chat is available.
  const wantsDiscussion = showDiscussion && Boolean(canMutateProp);
  useEffect(() => {
    if (wantsDiscussion) requestMatrixEngine();
  }, [wantsDiscussion]);
  const { detail, isLoading, error, refresh } = useSpaceContextSection(
    spaceSlug,
    sectionKey,
  );
  const sectionTitle = useSpaceContextSectionTitle(
    detail?.section.sectionKey === sectionKey ? detail.section : sectionKey,
  );
  const [draftOpen, setDraftOpen] = useState(false);

  useEffect(() => {
    setDraftOpen(false);
  }, [sectionKey]);

  const persistRoomId = useCallback(
    (roomId: string) =>
      storeSpaceContextChatRoomRequest({
        spaceSlug,
        sectionKey,
        chatRoomId: roomId,
        getAccessToken,
      }),
    [getAccessToken, sectionKey, spaceSlug],
  );

  const agent = useSpaceContextSectionAgent(sectionKey, sectionTitle);
  const agentContext = useMemo(
    () => ({ kind: 'space_context' as const, sectionKey }),
    [sectionKey],
  );

  const handleAgentMessage = useCallback(() => {
    void refresh();
  }, [refresh]);

  const section =
    detail?.section.sectionKey === sectionKey ? detail.section : undefined;
  const official = section ? officialSectionMarkdown(section) : null;
  const onVoting = section?.status === 'proposed';
  const canPropose =
    canMutate &&
    !!section &&
    !onVoting &&
    (section.status !== 'ratified' ||
      section.hasDraftChanges ||
      section.pendingChange != null);

  return (
    <>
      {section ? (
        <SectionInfo
          section={section}
          spaceSlug={spaceSlug}
          canMutate={canMutate}
          onWithdrawn={onClose}
        />
      ) : null}
      {official?.trim() ? (
        <div className="space-y-2 border-b border-border/70 px-4 py-3">
          <p className="craft-meta">{t('chat.officialLabel')}</p>
          <MemoryProse
            source={official}
            className="text-2 leading-relaxed text-foreground"
          />
        </div>
      ) : null}

      <div className="space-y-3 border-b border-border/70 px-3.5 py-3">
        <div className="flex items-center justify-between gap-2">
          <p className="craft-meta">{t('chat.draftLabel')}</p>
          <Button
            type="button"
            variant="outline"
            colorVariant="neutral"
            disabled={!section}
            onClick={() => setDraftOpen(true)}
          >
            {t('chat.showDraft')}
          </Button>
        </div>
        {canPropose ? (
          <Button
            type="button"
            disabled={
              !section.markdown.trim() && section.pendingChange !== 'remove'
            }
            onClick={() => onPropose([sectionKey])}
          >
            {t('chat.propose')}
          </Button>
        ) : null}
      </div>
      {section ? (
        <SpaceContextDraftDialog
          open={draftOpen}
          onOpenChange={setDraftOpen}
          spaceSlug={spaceSlug}
          sectionKey={sectionKey}
          sectionTitle={sectionTitle}
          markdown={section.markdown}
          canEdit={canMutate}
          onVoting={onVoting}
        />
      ) : null}

      {!showDiscussion ? (
        // Reading only: no discussion, but a section that fails to load says so.
        error ? (
          <p className="px-4 py-3 text-2 text-neutral-11">
            {t('chat.loadError')}
          </p>
        ) : null
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 py-3">
          {error ? (
            <p className="text-2 text-neutral-11">{t('chat.loadError')}</p>
          ) : !canMutateProp ? (
            // The discussion is for members (`canMutateProp`), whether or not
            // this delivery lets them edit.
            <p className="text-2 text-neutral-11">{t('chat.membersOnly')}</p>
          ) : !isMatrixAvailable ? (
            <p className="text-2 text-neutral-11">{t('chat.signInHint')}</p>
          ) : isLoading || !detail ? (
            <p className="text-2 text-neutral-11">{t('chat.connecting')}</p>
          ) : (
            <MatrixDiscussionThread
              key={`${spaceSlug}:${sectionKey}`}
              threadKey={`${spaceSlug}:${sectionKey}`}
              initialChatRoomId={detail.section.chatRoomId}
              chatRoomResolved
              roomTitle={t('chat.roomTitle', {
                section: sectionTitle,
                space: spaceTitle?.trim() || spaceSlug,
              })}
              roomType={HYPHA_ROOM_TYPES.context}
              persistRoomId={persistRoomId}
              spaceSlug={spaceSlug}
              agent={agent}
              agentContext={agentContext}
              onAgentMessage={handleAgentMessage}
              welcomeText={t('chat.empty', { section: sectionTitle })}
              welcomeSenderName={t('chat.title')}
              placeholder={tCoherence('saySomething')}
              connectingLabel={t('chat.connecting')}
              unavailableLabel={t('chat.unavailable')}
              logLabel="SpaceContextChatPanel"
              messagesClassName="flex min-h-[14rem] flex-1 flex-col"
              composerClassName="-mx-4 border-t border-border/70"
            />
          )}
        </div>
      )}
    </>
  );
}

/** Suggested additions or removals, and the proposal link while on voting. */
function SectionInfo({
  section,
  spaceSlug,
  canMutate,
  onWithdrawn,
}: {
  section: SpaceContextSectionRecord;
  spaceSlug: string;
  canMutate: boolean;
  onWithdrawn: () => void;
}) {
  const t = useTranslations('SpaceContext');
  const locale = useLocale() as Locale;
  const { getAccessToken } = useAuthentication();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const notice = sectionNotice(section, t);
  const onVoting = section.status === 'proposed';
  const showStatus = section.status !== 'ratified';
  const proposalHref =
    onVoting && section.proposalSlug
      ? getProposalPath(locale, spaceSlug, section.proposalSlug)
      : null;
  const canWithdrawAddition =
    canMutate && !onVoting && section.pendingChange === 'add';

  const run = async (action: () => Promise<unknown>, done: string) => {
    setActionError(null);
    setMessage(null);
    setBusy(true);
    try {
      await action();
      setMessage(done);
      await revalidateSpaceContext(spaceSlug);
      return true;
    } catch {
      setActionError(t('error.change'));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const withdrawAddition = async () => {
    const done = await run(
      () =>
        discardSpaceContextSuggestionRequest({
          spaceSlug,
          sectionKey: section.sectionKey,
          getAccessToken,
        }),
      t('success.additionWithdrawn'),
    );
    if (done) onWithdrawn();
  };

  if (
    !showStatus &&
    !section.pendingChange &&
    !canWithdrawAddition &&
    !message &&
    !actionError
  ) {
    return null;
  }

  return (
    <div className="space-y-3 border-b border-border/70 px-4 py-3">
      {showStatus || section.pendingChange ? (
        <div className="flex flex-wrap items-center gap-2">
          {showStatus ? (
            <SpaceContextStatusChip status={section.status} />
          ) : null}
          <SpaceContextChangeBadge change={section.pendingChange} />
        </div>
      ) : null}

      {notice ? (
        <p className="craft-card craft-meta px-3 py-2">{notice}</p>
      ) : null}

      {proposalHref ? (
        <Link
          href={proposalHref}
          scroll={false}
          className="text-2 font-medium text-foreground underline-offset-2 hover:underline"
        >
          {t('card.viewProposal')}
        </Link>
      ) : null}

      {canWithdrawAddition ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            colorVariant="neutral"
            disabled={busy}
            onClick={() => void withdrawAddition()}
          >
            {t('reader.withdrawAddition')}
          </Button>
        </div>
      ) : null}

      {actionError ? (
        <p className="text-2 text-error-11" role="alert">
          {actionError}
        </p>
      ) : message ? (
        <p className="text-2 text-neutral-11" role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
