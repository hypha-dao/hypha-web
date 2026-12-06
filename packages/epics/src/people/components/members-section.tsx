'use client';

import { FC, useCallback, useLayoutEffect, useState } from 'react';
import { Text } from '@radix-ui/themes';
import { SectionLoadMore } from '@hypha-platform/ui/server';

import { MembersList } from './members-list';
import { MemberFeedLayoutToggle } from './member-feed-layout-toggle';
import { SpaceMemberInviteButton } from './space-member-invite-button';
import { useMembersSection } from '../hooks/use-members-section';
import { ExitSpace, UseMembers, useSpaceMember } from '../../spaces';
import { Empty } from '../../common';
import { ExpandableToolbarSearch } from '../../common/expandable-toolbar-search';
import { SpaceEmptyCard } from '../../common/space-empty-card';
import { ActionGate } from '../../common/action-capabilities';
import { Button } from '@hypha-platform/ui';
import {
  useSpaceBySlug,
  useMe,
  useIsDelegate,
} from '@hypha-platform/core/client';
import { useAuthentication } from '@hypha-platform/authentication';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useFormatter, useTranslations } from 'next-intl';
import { Bot, Users } from 'lucide-react';
import { Tabs, ScrollableTabsList, TabsTrigger } from '@hypha-platform/ui';
import {
  getAgentAvatarInitials,
  tagGroupAccentClass,
  useMobilizedAiAgents,
} from '../../common/ai-agent-competencies';
import {
  DEFAULT_MEMBER_FEED_LAYOUT,
  readStoredMemberFeedLayout,
  writeStoredMemberFeedLayout,
  type MemberFeedLayout,
} from '../utils/member-feed-layout';

const memberDirectoryClass = (layout: MemberFeedLayout) =>
  layout === 'list'
    ? 'member-list flex w-full flex-col gap-2'
    : 'member-list grid w-full grid-cols-1 gap-3 @min-[40rem]/members:grid-cols-2 @min-[62rem]/members:grid-cols-3';

type MemberSectionProps = {
  basePath: string;
  useMembers: UseMembers;
  spaceSlug?: string;
  refreshInterval?: number;
  energySharingOnly?: boolean;
};

export const MembersSection: FC<MemberSectionProps> = ({
  basePath,
  useMembers,
  spaceSlug,
  refreshInterval,
  energySharingOnly,
}) => {
  const tCommon = useTranslations('Common');
  const tMembers = useTranslations('MembersTab');
  const tSpaces = useTranslations('Spaces');
  const tCoherence = useTranslations('CoherenceTab');
  const format = useFormatter();
  const [entityFilter, setEntityFilter] = useState<'member' | 'space' | 'ai'>(
    'member',
  );
  const [layout, setLayout] = useState<MemberFeedLayout>(
    DEFAULT_MEMBER_FEED_LAYOUT,
  );
  useLayoutEffect(() => {
    setLayout(readStoredMemberFeedLayout());
  }, []);
  const handleLayoutChange = useCallback((next: MemberFeedLayout) => {
    setLayout(next);
    writeStoredMemberFeedLayout(next);
  }, []);
  const {
    pages,
    isLoading,
    loadMore,
    pagination,
    personCount,
    spaceCount,
    onUpdateSearch,
    searchTerm,
  } = useMembersSection({
    useMembers,
    spaceSlug,
    refreshInterval,
    energySharingOnly,
  });
  const { space } = useSpaceBySlug(spaceSlug as string);
  const { isMember, isMemberLoading } = useSpaceMember({
    spaceId: space?.web3SpaceId as number,
  });
  const params = useParams();
  const lang = typeof params.lang === 'string' ? params.lang : 'en';
  const { person } = useMe();
  const { isAuthenticated, canLogin } = useAuthentication();
  const { isDelegate } = useIsDelegate({
    spaceId: space?.web3SpaceId as number,
  });
  const isDisabled = !isAuthenticated || !isMember;
  const canDelegateLink = !isDisabled && Boolean(person?.slug);
  const tooltipMessage = !isAuthenticated
    ? tCommon('signIn')
    : !isMember
    ? tCommon('joinSpaceToUse')
    : '';

  const aiAgents = useMobilizedAiAgents(spaceSlug);
  const aiAgentCount = aiAgents.length;

  return (
    <div className="flex flex-col w-full justify-center items-center gap-4">
      <div className="w-full">
        <Tabs
          value={entityFilter}
          onValueChange={(value) =>
            setEntityFilter(value as 'member' | 'space' | 'ai')
          }
        >
          <ScrollableTabsList triggerVariant="switch">
            <TabsTrigger value="member" variant="switch">
              <span className="inline-flex items-center gap-1">
                <span>{tMembers('member')}</span>
                <span className="text-xs text-muted-foreground">
                  ({Intl.NumberFormat().format(personCount)})
                </span>
              </span>
            </TabsTrigger>
            <TabsTrigger value="space" variant="switch">
              <span className="inline-flex items-center gap-1">
                <span>{tMembers('space')}</span>
                <span className="text-xs text-muted-foreground">
                  ({Intl.NumberFormat().format(spaceCount)})
                </span>
              </span>
            </TabsTrigger>
            <TabsTrigger value="ai" variant="switch">
              <span className="inline-flex items-center gap-1">
                <span>{tMembers('aiAgents')}</span>
                <span className="text-xs text-muted-foreground">
                  ({Intl.NumberFormat().format(aiAgentCount)})
                </span>
              </span>
            </TabsTrigger>
          </ScrollableTabsList>
        </Tabs>
      </div>
      <div className="flex w-full min-w-0 flex-col gap-2 lg:flex-row lg:items-center">
        <div className="relative flex w-full min-w-0 items-center lg:flex-1">
          <ExpandableToolbarSearch
            placeholder={tMembers('searchMembers')}
            ariaLabel={tMembers('searchMembers')}
            onChange={onUpdateSearch}
            disabled={entityFilter === 'ai'}
            desktopClassName="hidden w-full min-w-0 sm:block lg:flex-1"
            inputClassName="w-full"
          />
        </div>
        <div className="flex w-full flex-wrap items-center justify-end gap-2 lg:w-auto lg:shrink-0 lg:flex-nowrap">
          <MemberFeedLayoutToggle
            layout={layout}
            onChange={handleLayoutChange}
          />
          {isMember && spaceSlug ? (
            <div className="hidden sm:contents">
              <ActionGate
                kind="member-action"
                fullAppPath={`/${lang}/dho/${spaceSlug}/members`}
                label={tMembers('inviteMember')}
                className="shrink-0"
              >
                <div className="shrink-0">
                  <SpaceMemberInviteButton spaceSlug={spaceSlug} lang={lang} />
                </div>
              </ActionGate>
            </div>
          ) : null}
          {/* No login here (read-only host): nothing to exit or delegate. */}
          {canLogin ? (
            <div className="hidden sm:contents">
              <ActionGate
                kind="member-action"
                fullAppPath={`/${lang}/dho/${spaceSlug ?? ''}/members`}
                label={tSpaces('exitSpace')}
                className="shrink-0"
              >
                <div className="shrink-0">
                  <ExitSpace web3SpaceId={space?.web3SpaceId as number} />
                </div>
              </ActionGate>
            </div>
          ) : null}
          {canLogin && !isDelegate ? (
            <ActionGate
              kind="member-action"
              fullAppPath={`/${lang}/dho/${spaceSlug ?? ''}/members`}
              label={tMembers('delegateVoting')}
              className="shrink-0"
            >
              {canDelegateLink ? (
                <Link
                  title={tooltipMessage || ''}
                  className={
                    isDisabled ? 'shrink-0 cursor-not-allowed' : 'shrink-0'
                  }
                  href={`${basePath}/${person!.slug}`}
                  scroll={false}
                >
                  <Button disabled={isDisabled || isMemberLoading}>
                    {tMembers('delegateVoting')}
                  </Button>
                </Link>
              ) : (
                <div
                  title={tooltipMessage || ''}
                  className="shrink-0 cursor-not-allowed"
                >
                  <Button disabled={isDisabled || isMemberLoading}>
                    {tMembers('delegateVoting')}
                  </Button>
                </div>
              )}
            </ActionGate>
          ) : null}
        </div>
      </div>
      {entityFilter === 'ai' ? (
        aiAgents.length === 0 ? (
          <SpaceEmptyCard
            icon={Bot}
            title={tMembers('emptyCard.aiTitle')}
            description={tMembers('aiAgentsEmptyState')}
          />
        ) : (
          <div className="@container/members w-full">
            <div className={memberDirectoryClass(layout)}>
              {aiAgents.map((agent) =>
                layout === 'list' ? (
                  <div
                    key={agent.id}
                    className="craft-card flex items-center gap-3 px-3 py-2"
                  >
                    <div
                      className={`craft-icon-box flex h-10 w-10 shrink-0 items-center justify-center text-xs font-semibold ${tagGroupAccentClass(
                        agent.tagGroup,
                      )}`}
                      aria-hidden="true"
                    >
                      {getAgentAvatarInitials(tCoherence(agent.role))}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">
                        {tCoherence(agent.role)}
                      </div>
                      <div className="craft-meta truncate">
                        {tCoherence(agent.focus)}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div key={agent.id} className="craft-card p-4">
                    <div className="mb-3 flex items-start gap-3">
                      <div
                        className={`craft-icon-box flex h-10 w-10 shrink-0 items-center justify-center text-xs font-semibold ${tagGroupAccentClass(
                          agent.tagGroup,
                        )}`}
                        aria-hidden="true"
                      >
                        {getAgentAvatarInitials(tCoherence(agent.role))}
                      </div>
                      <div className="min-w-0">
                        <div className="mb-1 text-sm font-medium text-foreground">
                          {tCoherence(agent.role)}
                        </div>
                        <div className="craft-meta">
                          {tCoherence(`tagGroup.${agent.tagGroup}`)}
                        </div>
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {tCoherence(agent.focus)}
                    </p>
                    <ul className="mt-3 space-y-1.5 text-sm text-muted-foreground">
                      {agent.roleDefinition.map((line, index) => (
                        <li
                          key={`${agent.id}-def-${index}`}
                          className="leading-relaxed"
                        >
                          {index + 1}. {tCoherence(line)}
                        </li>
                      ))}
                    </ul>
                    <div className="mt-4 text-xs text-muted-foreground">
                      {tMembers('aiAgentsMobilizedCount', {
                        count: agent.mobilizedCount,
                      })}
                      {' · '}
                      {tMembers('aiAgentsLastActive', {
                        date: format.dateTime(new Date(agent.lastMobilizedAt), {
                          dateStyle: 'medium',
                        }),
                      })}
                    </div>
                  </div>
                ),
              )}
            </div>
          </div>
        )
      ) : !isLoading && pagination?.total === 0 ? (
        searchTerm?.trim() ? (
          <Empty>
            <p>{tMembers('listIsEmpty')}</p>
          </Empty>
        ) : (
          <SpaceEmptyCard
            icon={Users}
            title={tMembers('emptyCard.title')}
            description={tMembers('emptyCard.description')}
          />
        )
      ) : (
        <div className="@container/members w-full">
          <div className={memberDirectoryClass(layout)}>
            {Array.from({ length: pages }).map((_, index) => (
              <MembersList
                basePath={basePath}
                page={index + 1}
                key={index}
                useMembers={useMembers}
                spaceId={space?.id}
                spaceSlug={spaceSlug}
                searchTerm={searchTerm}
                refreshInterval={refreshInterval}
                energySharingOnly={energySharingOnly}
                entityFilter={entityFilter}
                layout={layout}
              />
            ))}
          </div>
        </div>
      )}
      {entityFilter === 'ai' || pagination?.total === 0 ? null : (
        <SectionLoadMore
          onClick={loadMore}
          disabled={
            isLoading ||
            (pagination &&
              (pagination.totalPages === pages || !pagination.hasNextPage))
          }
          isLoading={isLoading}
        >
          <Text>
            {isLoading
              ? tMembers('loading')
              : pagination &&
                (pagination.totalPages === pages || !pagination.hasNextPage)
              ? tMembers('noMoreMembers')
              : tMembers('loadMoreMembers')}
          </Text>
        </SectionLoadMore>
      )}
    </div>
  );
};
