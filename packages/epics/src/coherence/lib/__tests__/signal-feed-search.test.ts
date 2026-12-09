import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COHERENCE_TYPE_OPTIONS } from '../../../../../core/src/coherence/coherence-types';
import { shouldSubmitComposerOnEnter } from '../composer-enter';
import { isArchivedSignalVoteError } from '../signal-upvote-errors';
import { signalTypeIcon } from '../../components/signal-type-icon';

const upvoteSource = readFileSync(
  resolve(__dirname, '../../components/signal-upvote-button.tsx'),
  'utf8',
);
const upvoteCellSource = readFileSync(
  resolve(__dirname, '../../components/signal-upvote-cell.tsx'),
  'utf8',
);
const feedRowSource = readFileSync(
  resolve(__dirname, '../../components/signal-feed-row.tsx'),
  'utf8',
);
const pageSource = readFileSync(
  resolve(__dirname, '../../components/signal-page.tsx'),
  'utf8',
);
const descriptionBodySource = readFileSync(
  resolve(__dirname, '../../components/signal-description-body.tsx'),
  'utf8',
);
const feedSource = readFileSync(
  resolve(__dirname, '../../components/coherence-block.tsx'),
  'utf8',
);
const badgeSource = readFileSync(
  resolve(__dirname, '../../components/signal-type-badge.tsx'),
  'utf8',
);

describe('signal type icons', () => {
  it('maps every supported coherence type, and no extra type', () => {
    const mapped = COHERENCE_TYPE_OPTIONS.map((option) => option.type);
    expect(mapped).toEqual([
      'Need',
      'Resource',
      'Opportunity',
      'Risk',
      'Tension',
      'Insight',
      'Action',
      'Impact',
      'Bug',
      'Trend',
      'Proposal',
    ]);
    for (const option of COHERENCE_TYPE_OPTIONS) {
      expect(signalTypeIcon(option.type), option.type).toBeTruthy();
    }
    expect(signalTypeIcon('NotAType')).toBeUndefined();
    expect(badgeSource).toContain('SignalTypeIcon');
  });
});

describe('upvote cell shared by the list and the detail', () => {
  it('uses one stacked cell and the canonical measure', () => {
    expect(feedRowSource).toContain('<SignalUpvoteButton');
    expect(pageSource).toContain('<SignalUpvoteButton');
    expect(feedRowSource).toContain('sort={sort}');
    expect(feedRowSource).not.toContain('timeFrame={timeFrame}');
    expect(upvoteSource).not.toContain('timeFrame');
    expect(pageSource).not.toContain('sort={sort}');
    expect(upvoteSource).toContain('signalUpvoteCellMeasure');
    expect(upvoteSource).toContain('<SignalUpvoteCellChrome');
    expect(upvoteCellSource).toContain('data-testid="signal-upvote-figure"');
    expect(upvoteCellSource).toContain("'signal-vote-up'");
    expect(upvoteCellSource).toContain("'signal-vote-down'");
    expect(upvoteCellSource).toContain('ArrowUp');
    expect(upvoteCellSource).toContain('ArrowDown');
    expect(upvoteCellSource).toContain('rounded-none');
    expect(upvoteCellSource).not.toContain('rounded-full');
    expect(upvoteCellSource).toContain('<PopoverAnchor asChild>');
    expect(upvoteCellSource).not.toContain("t('net')");
    expect(upvoteSource).toContain('resolveSignalVoteAction');
    expect(upvoteSource).toContain('applyPendingSignalUpvotes');
    expect(upvoteSource).toContain('votingPowerPercent: percent');
    expect(upvoteSource).toContain('handleConfirmAllocation');
    expect(upvoteSource).toContain("t('confirmVote')");
    expect(upvoteSource).toContain("t('cancelVote')");
    expect(upvoteSource).toContain('<Slider');
    expect(upvoteSource).toContain('<SignalVoteTotals');
    expect(upvoteSource).toContain('<SignalVoteRoster');
    const buttonAt = feedRowSource.indexOf('<SignalUpvoteButton');
    const metaAt = feedRowSource.indexOf('data-testid="signal-card-meta"');
    const imageAt = feedRowSource.indexOf('data-testid="signal-card-image"');
    expect(buttonAt).toBeGreaterThan(-1);
    expect(metaAt).toBeGreaterThan(buttonAt);
    expect(imageAt).toBeGreaterThan(metaAt);
    expect(feedRowSource).toContain('layout="stack"');
    expect(feedRowSource).toContain('signalListImage');
    // Slim vote column + compact thumb beside the title block.
    expect(feedRowSource).toContain('w-10 shrink-0');
    expect(feedRowSource).toContain('h-14 w-14');
    expect(feedRowSource).toContain('items-start gap-2.5');
    expect(feedRowSource).toContain('@container');
    const pageTitleAt = pageSource.indexOf('{signal.title}');
    const pageButtonAt = pageSource.indexOf('<SignalUpvoteButton');
    const openAt = pageSource.indexOf('data-testid="signal-open-discussion"');
    expect(pageTitleAt).toBeGreaterThan(-1);
    expect(pageButtonAt).toBeGreaterThan(pageTitleAt);
    expect(openAt).toBeGreaterThan(pageButtonAt);
    expect(pageSource).toContain("t('openDiscussion')");
    expect(pageSource).toContain('onClick={openChat}');
    expect(pageSource).toContain('openedDiscussionSlug');
    expect(pageSource).toContain('data-member-signal-detail');
    expect(pageSource).toContain('<SignalDescriptionBody');
    expect(descriptionBodySource).toContain('prepareSignalDescriptionMarkdown');
    expect(pageSource).toContain('data-testid="signal-page-origin"');
    expect(pageSource).toContain('layout="row"');
    expect(pageSource).not.toContain('gap-x-[clamp(1.5rem,6cqi,5rem)]');
    expect(pageSource).not.toContain('flex-nowrap');
    expect(pageSource).toContain('signalDiscussionCount');
    expect(upvoteSource).not.toContain("t('totalUpvotes')");
    expect(upvoteSource).not.toContain("t('supportersCount')");
    const voteSummarySource = readFileSync(
      resolve(__dirname, '../../components/signal-vote-summary.tsx'),
      'utf8',
    );
    expect(voteSummarySource).toContain("t('votes')");
    expect(voteSummarySource).toContain("t('noVotesYet')");
    expect(voteSummarySource).toContain("t('voteUp')");
    expect(voteSummarySource).toContain("t('voteDown')");
    expect(voteSummarySource).toContain("t('upVotesCount'");
    expect(voteSummarySource).toContain("t('upVotesPower'");
    expect(feedRowSource).not.toContain("t('signalCreatedBy')");
    expect(feedRowSource).toContain('spaceSlug={spaceSlug}');
    expect(pageSource).toContain('spaceSlug={spaceSlug}');
    expect(upvoteSource).not.toContain("variant === 'feed'");
    expect(upvoteSource).not.toContain("variant === 'page'");
    expect(upvoteSource).toContain('isArchivedSignalVoteError');
    expect(upvoteSource).toContain("t('upvoteArchived')");
  });
});

describe('feed title search', () => {
  it('filters the full fetched list by title, people, and type, then ranks across all time', () => {
    expect(feedSource).toContain('filterSignalsByTitle');
    expect(feedSource).toContain(
      "rankSignals(matched, { sort, timeFrame: 'all' })",
    );
    expect(feedSource).toContain('SIGNAL_PERSON_QUERY_KEY');
    expect(feedSource).toContain('canonicalSignalType');
    expect(feedSource).toContain("SIGNAL_TITLE_QUERY_KEY = 'q'");
    expect(feedSource).not.toContain('search:');
    expect(feedSource).toContain('signalTitleNoResults');
    const filtersSource = readFileSync(
      resolve(__dirname, '../../components/signal-feed-filters.tsx'),
      'utf8',
    );
    expect(filtersSource).toContain('<ExpandableToolbarSearch');
    expect(filtersSource).toContain('testId="signal-title-search"');
    expect(filtersSource).toContain('rootClassName="min-w-0 flex-1"');
    expect(filtersSource).not.toContain('sm:max-w-sm');
    const searchControlSource = readFileSync(
      resolve(__dirname, '../../../../../ui/src/expandable-toolbar-search.tsx'),
      'utf8',
    );
    expect(searchControlSource).toContain('type="search"');
    expect(searchControlSource).toContain('data-testid={testId}');
    expect(searchControlSource).toContain("iconClassName = 'text-accent-9'");
    expect(searchControlSource).toContain('size="16px"');
    expect(filtersSource).toContain('flex min-w-0 flex-col gap-4');
    expect(filtersSource).toContain('data-testid="signal-stage-tabs"');
    expect(filtersSource).toContain('signalStageOpen');
    expect(filtersSource).toContain('signalStageDiscussion');
    expect(filtersSource).not.toContain('signalStageConverted');
    expect(filtersSource).toContain('signalStageArchived');
    expect(filtersSource).toContain('variant="switch"');
    expect(
      filtersSource.indexOf('data-testid="signal-stage-tabs"'),
    ).toBeLessThan(filtersSource.indexOf('testId="signal-title-search"'));
    const sortToggleSource = readFileSync(
      resolve(__dirname, '../../components/signal-feed-sort-toggle.tsx'),
      'utf8',
    );
    expect(sortToggleSource).toContain('data-testid="signal-sort-tabs"');
    expect(sortToggleSource).toContain('triggerVariant="switch"');
    expect(sortToggleSource).toContain('variant="switch"');
    expect(sortToggleSource).toContain('overflow-x-hidden');
    expect(sortToggleSource).not.toContain('ScrollableTabsList');
    expect(sortToggleSource).not.toContain('grid-cols-3');
    expect(sortToggleSource).not.toContain('!bg-foreground');
    expect(filtersSource).toContain('<SignalFeedSortToggle');
    expect(filtersSource).not.toContain("t('signalSortBy')");
    expect(filtersSource).toContain('filtersClear');
    expect(filtersSource).toContain('signal-filter-chips');
    expect(filtersSource).toContain('onClearFilters');
    expect(feedSource).toContain('readStoredSignalFeedSort');
    expect(feedSource).toContain('writeStoredSignalFeedSort');
    expect(feedSource).toContain('readStoredSignalFeedStage');
    expect(feedSource).toContain('signalFeedStage');
    expect(feedSource).toContain('includeArchived: true');
    expect(filtersSource).toContain('signal-people-pill');
    expect(filtersSource).toContain("t('signalFilterPeople')");
    expect(filtersSource).toContain("t('signalFilterDomain')");
    expect(filtersSource).toContain("t('signalFilterByType')");
    expect(filtersSource).toContain('labelTrigger');
    expect(filtersSource).toContain('role="listbox"');
    const chipsSource = readFileSync(
      resolve(__dirname, '../../../../../ui/src/chips.tsx'),
      'utf8',
    );
    expect(chipsSource).toContain('modalPopover &&');
    expect(chipsSource).toContain("modalPopover ? 'z-[60]'");
    expect(chipsSource).toContain('data-feed-filter-sheet');
    expect(chipsSource).toContain('nestedDialogContainer');
    expect(chipsSource).not.toContain('onClick={handleTogglePopover}');
    expect(chipsSource).not.toContain('handleTogglePopover');
    const feedFilterMenuSource = readFileSync(
      resolve(__dirname, '../../../common/feed-filter-menu.tsx'),
      'utf8',
    );
    expect(feedFilterMenuSource).toContain('data-feed-filter-sheet');
    expect(filtersSource).toContain('person.id === currentPersonId');
    expect(filtersSource).not.toContain('data-testid="signal-creator-mine"');
    expect(filtersSource).not.toContain("t('signalFilterMine')");
    expect(feedSource).toContain('signal.creatorId');
    expect(feedSource).not.toContain('assigneeIds');
    expect(filtersSource).toContain('<MultiSelect');
    expect(filtersSource).toContain("t('filterOptionSearch')");
    expect(filtersSource).toContain('signal-domain-pill');
    expect(filtersSource).toContain('signal-type-pill');
    expect(feedSource).toContain('SIGNAL_DOMAIN_QUERY_KEY');
    expect(feedSource).toContain('selectedDomainSlug');
    expect(filtersSource).toContain('COHERENCE_OVERVIEW_TYPES');
    expect(filtersSource).not.toContain('signal-time-frame-pill');
    const cardSource = readFileSync(
      resolve(__dirname, '../../components/signal-feed-card.tsx'),
      'utf8',
    );
    expect(cardSource).toContain('useSignalCreatorMeta');
    expect(cardSource).toContain('data-testid="signal-card-creator"');
    expect(feedSource).toContain('SignalFeedLayoutToggle');
    expect(feedSource).toContain('writeStoredSignalFeedLayout');
    expect(feedSource).not.toContain('leading={');
    const layoutToggleSource = readFileSync(
      resolve(__dirname, '../../components/signal-feed-layout-toggle.tsx'),
      'utf8',
    );
    expect(layoutToggleSource).toContain('signal-layout-list');
    expect(layoutToggleSource).toContain('signal-layout-cards');
    expect(layoutToggleSource).toContain('size-7');
    expect(feedSource).toContain("t('newSignal')");
    expect(feedSource).toContain('coherence/new-signal');
    expect(feedSource).not.toContain("t('createSignal')");
    expect(feedSource).not.toContain('<Plus');
  });
});

describe('composer IME and archived votes', () => {
  it('does not submit while an IME composition is confirming Enter', () => {
    expect(
      shouldSubmitComposerOnEnter({
        key: 'Enter',
        isComposing: true,
        keyCode: 229,
      }),
    ).toBe(false);
    expect(shouldSubmitComposerOnEnter({ key: 'Enter', keyCode: 229 })).toBe(
      false,
    );
    expect(shouldSubmitComposerOnEnter({ key: 'Enter' })).toBe(true);
    expect(shouldSubmitComposerOnEnter({ key: 'a' })).toBe(false);
  });

  it('recognises an archived-signal rejection and ignores other failures', () => {
    expect(isArchivedSignalVoteError(new Error('Archived signal'))).toBe(true);
    expect(isArchivedSignalVoteError(new Error('upvote failed'))).toBe(false);
    expect(isArchivedSignalVoteError('archived signal')).toBe(false);
  });
});
