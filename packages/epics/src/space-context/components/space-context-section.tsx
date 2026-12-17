'use client';

import {
  isProposableSection,
  officialSectionMarkdown,
  sectionMatchesFilter,
  type SpaceContextFilter,
  type SpaceContextSectionKey,
} from '@hypha-platform/core/client';
import { useSpaceBySlug } from '@hypha-platform/core/client';
import {
  Button,
  ScrollableTabsList,
  Skeleton,
  Tabs,
  TabsContent,
  TabsTrigger,
} from '@hypha-platform/ui';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useRouter, useSearchParams } from 'next/navigation';
import { Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActionGate } from '../../common/action-capabilities';
import { namedSpaceScreen } from '../../common/space-section-nav';
import { useHumanChatPanel } from '../../common/human-chat-panel-context';
import { useCanMutateInSpace } from '../../spaces/hooks/use-can-mutate-in-space.web3.rpc';
import { useCompassEditable } from '../hooks/use-compass-editable';
import { useSpaceContext } from '../hooks/use-space-context';
import { localizedSpaceContextSectionTitle } from '../section-title';
import { SpaceContextAddSectionDialog } from './space-context-add-section-dialog';
import { SpaceContextCard } from './space-context-card';
import { SpaceContextChatPanel } from './space-context-chat-panel';
import { SpaceContextDraftDialog } from './space-context-dialogs';
import { SpaceContextEmpty } from './space-context-empty';
import { spaceContextProposeHref } from './propose-href';

const FILTERS: SpaceContextFilter[] = [
  'all',
  'proposed',
  'accepted',
  'rejected',
  'drafts',
];
const SECTION_PARAM = 'section';

/** Mirrors the open section into `?section=` so the panel can be linked. */
function writeSectionParam(sectionKey: SpaceContextSectionKey | null) {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search);
  if (sectionKey) params.set(SECTION_PARAM, sectionKey);
  else params.delete(SECTION_PARAM);
  const query = params.toString();
  const href = `${window.location.pathname}${query ? `?${query}` : ''}`;
  if (href === `${window.location.pathname}${window.location.search}`) return;
  window.history.replaceState(window.history.state, '', href);
}

export function SpaceContextSection({
  spaceSlug,
  readOnly = false,
  proposeHref: proposeHrefFor,
}: {
  spaceSlug: string;
  /**
   * Reading only (white label): no discussion or section agent. Editing, add
   * section and Submit for voting follow the `compass-write` capability: off
   * (hidden, or a full-app link for Submit for voting) unless the delivery
   * enabled them. The main app leaves it off.
   */
  readOnly?: boolean;
  /**
   * Where Submit for voting goes, for the chosen sections (none: all). The
   * main app's ratify page by default; a white-label tree passes its own URL
   * (`router.push` is not remapped by its link guard).
   */
  proposeHref?: (sectionKeys: SpaceContextSectionKey[]) => string;
}) {
  const t = useTranslations('SpaceContext');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { space } = useSpaceBySlug(spaceSlug);
  const { canMutate: isMember } = useCanMutateInSpace({ spaceSlug, space });
  // A signed-in member on a host with login is a member too; read-only offers
  // no edit control there unless the client enabled `compass`.
  const canMutate = useCompassEditable(isMember, readOnly);
  const { overview, error, isLoading, refresh } = useSpaceContext(spaceSlug);
  const [filter, setFilter] = useState<SpaceContextFilter>('all');
  const {
    panelAvailable,
    spaceContextSection,
    openSpaceContextSection,
    closeSpaceContextSection,
  } = useHumanChatPanel();
  const [inlineSection, setInlineSection] =
    useState<SpaceContextSectionKey | null>(null);
  const openSection = panelAvailable
    ? spaceContextSection?.spaceSlug === spaceSlug
      ? spaceContextSection.sectionKey
      : null
    : inlineSection;
  const [draftKey, setDraftKey] = useState<SpaceContextSectionKey | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const sections = useMemo(() => overview?.sections ?? [], [overview]);
  const hasEligibleSection = sections.some(isProposableSection);

  const showSection = useCallback(
    (sectionKey: SpaceContextSectionKey) => {
      if (panelAvailable) {
        openSpaceContextSection({
          spaceSlug,
          sectionKey,
          readOnly,
          proposeHref: proposeHrefFor,
        });
      } else {
        setInlineSection(sectionKey);
      }
      writeSectionParam(sectionKey);
    },
    [
      openSpaceContextSection,
      panelAvailable,
      proposeHrefFor,
      readOnly,
      spaceSlug,
    ],
  );
  const hideSection = useCallback(() => {
    if (panelAvailable) closeSpaceContextSection();
    else setInlineSection(null);
  }, [closeSpaceContextSection, panelAvailable]);

  useEffect(() => {
    if (!overview || !openSection) return;
    if (!sections.some((section) => section.sectionKey === openSection)) {
      hideSection();
    }
  }, [hideSection, openSection, overview, sections]);

  const sectionParam = searchParams?.get(SECTION_PARAM)?.trim() || null;
  const appliedSectionParamRef = useRef<string | null>(null);
  useEffect(() => {
    if (!overview || !sectionParam) return;
    if (appliedSectionParamRef.current === sectionParam) return;
    appliedSectionParamRef.current = sectionParam;
    const linked = sections.find(
      (section) => section.sectionKey === sectionParam,
    );
    if (linked) showSection(linked.sectionKey);
  }, [overview, sectionParam, sections, showSection]);

  const shownSectionRef = useRef(openSection);
  // The right panel can appear while a section is open beside the cards
  // (signing in on a white-label host): the section moves into it. Declared
  // before the effect below, which would otherwise read the move as a close.
  useEffect(() => {
    if (!panelAvailable || !inlineSection) return;
    openSpaceContextSection({
      spaceSlug,
      sectionKey: inlineSection,
      readOnly,
      proposeHref: proposeHrefFor,
    });
    setInlineSection(null);
    shownSectionRef.current = null;
  }, [
    inlineSection,
    openSpaceContextSection,
    panelAvailable,
    proposeHrefFor,
    readOnly,
    spaceSlug,
  ]);
  useEffect(() => {
    if (shownSectionRef.current && !openSection) writeSectionParam(null);
    shownSectionRef.current = openSection;
  }, [openSection]);
  const featured = sections.find(
    (section) =>
      section.sectionKey === 'mission' &&
      officialSectionMarkdown(section) != null,
  );
  const sectionsForFilter = (item: SpaceContextFilter) =>
    sections.filter(
      (section) =>
        sectionMatchesFilter(section, item) &&
        !(featured && section.sectionKey === 'mission' && item === 'all'),
    );

  const draftSection =
    sections.find((section) => section.sectionKey === draftKey) ?? null;

  // The full-app link (ActionGate) is always the main app's page.
  const fullAppProposeHref = spaceContextProposeHref(locale, spaceSlug);
  const proposeTarget = (keys: SpaceContextSectionKey[]) =>
    proposeHrefFor
      ? proposeHrefFor(keys)
      : spaceContextProposeHref(locale, spaceSlug, keys);
  const proposeSections = (keys: SpaceContextSectionKey[]) => {
    router.push(proposeTarget(keys));
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-16 w-full" />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Skeleton key={index} className="h-72 w-full" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !overview) {
    return (
      <div className="craft-card px-4 py-6">
        <p className="text-2 text-error-11">{t('error.load')}</p>
        <Button
          type="button"
          className="mt-3"
          variant="outline"
          colorVariant="neutral"
          onClick={() => void refresh()}
        >
          {t('error.retry')}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
      <div className="craft-page-canvas flex min-w-0 flex-1 flex-col gap-4">
        <header className="craft-page-header">
          <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <h1 className="craft-page-title text-6 font-medium">
                {namedSpaceScreen(
                  'context',
                  t('title'),
                  space?.screenLayout,
                  locale,
                )}
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-3 sm:justify-end">
              {canMutate ? (
                <Button
                  type="button"
                  variant="outline"
                  colorVariant="neutral"
                  className="gap-1.5"
                  onClick={() => setAddOpen(true)}
                >
                  <Plus className="craft-icon" strokeWidth={1.25} aria-hidden />
                  {t('addSection.open')}
                </Button>
              ) : null}
              {isMember && hasEligibleSection ? (
                <ActionGate
                  kind="compass-write"
                  fullAppPath={fullAppProposeHref}
                  label={t('propose')}
                >
                  <Button type="button" onClick={() => proposeSections([])}>
                    {t('propose')}
                  </Button>
                </ActionGate>
              ) : null}
            </div>
          </div>
          {successMessage ? (
            <p className="text-2 text-success-11">{successMessage}</p>
          ) : null}
        </header>

        <Tabs
          value={filter}
          onValueChange={(value) => {
            if ((FILTERS as readonly string[]).includes(value)) {
              setFilter(value as SpaceContextFilter);
            }
          }}
          className="flex w-full flex-col gap-4"
        >
          <ScrollableTabsList triggerVariant="switch" aria-label={t('title')}>
            {FILTERS.map((item) => (
              <TabsTrigger key={item} value={item} variant="switch">
                <span className="inline-flex items-center gap-1">
                  <span>{t(`filters.${item}`)}</span>
                  <span className="text-xs text-muted-foreground">
                    (
                    {format.number(
                      sections.filter((section) =>
                        sectionMatchesFilter(section, item),
                      ).length,
                    )}
                    )
                  </span>
                </span>
              </TabsTrigger>
            ))}
          </ScrollableTabsList>
          {FILTERS.map((item) => {
            const visible = sectionsForFilter(item);
            return (
              <TabsContent key={item} value={item} className="mt-0 space-y-4">
                {sections.length === 0 && item === 'all' ? (
                  <SpaceContextEmpty
                    canMutate={canMutate}
                    readOnly={readOnly}
                    onStartMission={() => showSection('mission')}
                  />
                ) : (
                  <>
                    {featured && item === 'all' ? (
                      <SpaceContextCard
                        section={featured}
                        spaceSlug={spaceSlug}
                        featured
                        selected={openSection === featured.sectionKey}
                        canMutate={canMutate}
                        readOnly={readOnly}
                        onOpen={showSection}
                        onShowDraft={setDraftKey}
                      />
                    ) : null}

                    {visible.length === 0 ? (
                      <p className="craft-meta">{t('empty.filter')}</p>
                    ) : (
                      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {visible.map((section) => (
                          <SpaceContextCard
                            key={section.sectionKey}
                            section={section}
                            spaceSlug={spaceSlug}
                            selected={openSection === section.sectionKey}
                            canMutate={canMutate}
                            readOnly={readOnly}
                            onOpen={showSection}
                            onShowDraft={setDraftKey}
                          />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </TabsContent>
            );
          })}
        </Tabs>
      </div>

      {draftSection ? (
        <SpaceContextDraftDialog
          open
          onOpenChange={(open) => {
            if (!open) setDraftKey(null);
          }}
          spaceSlug={spaceSlug}
          sectionKey={draftSection.sectionKey}
          sectionTitle={localizedSpaceContextSectionTitle(draftSection, t)}
          markdown={draftSection.markdown}
          canEdit={canMutate}
          onVoting={draftSection.status === 'proposed'}
        />
      ) : null}

      {canMutate ? (
        <SpaceContextAddSectionDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          spaceSlug={spaceSlug}
          removedSections={overview.removedSections ?? []}
          onSuggested={async (key) => {
            setSuccessMessage(t('success.suggested'));
            await refresh();
            showSection(key);
          }}
        />
      ) : null}

      {openSection && !panelAvailable ? (
        <div className="xl:sticky xl:top-4 xl:self-start">
          <SpaceContextChatPanel
            spaceSlug={spaceSlug}
            spaceTitle={overview.spaceTitle}
            sectionKey={openSection}
            // Membership: the panel applies the edit rule itself, and its
            // discussion is for members whether or not they may edit here.
            canMutate={isMember}
            readOnly={readOnly}
            onClose={hideSection}
            onPropose={proposeSections}
          />
        </div>
      ) : null}
    </div>
  );
}
