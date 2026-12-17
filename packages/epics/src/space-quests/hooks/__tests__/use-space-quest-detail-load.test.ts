import { describe, expect, it } from 'vitest';
import {
  spaceQuestDetailSlug,
  spaceQuestDetailSwrKey,
  spaceQuestDetailViewState,
} from '../use-space-quests';

describe('spaceQuestDetailSwrKey', () => {
  it('does not fetch until auth and the access token are ready', () => {
    expect(
      spaceQuestDetailSwrKey({
        spaceSlug: 'garden',
        questSlug: 'soil',
        fetchReady: false,
        viewerId: 'did:privy:1',
      }),
    ).toBeNull();
  });

  it('fetches a real quest once auth is ready', () => {
    expect(
      spaceQuestDetailSwrKey({
        spaceSlug: 'garden',
        questSlug: 'soil',
        fetchReady: true,
        viewerId: 'did:privy:1',
      }),
    ).toEqual(['space-quests', 'garden', 'detail', 'soil', 'did:privy:1']);
  });

  it('does not treat a draft chat slug as a quest to poll', () => {
    expect(
      spaceQuestDetailSwrKey({
        spaceSlug: 'garden',
        questSlug: 'draft:42',
        fetchReady: true,
        viewerId: 'anonymous',
      }),
    ).toBeNull();
  });
});

describe('spaceQuestDetailViewState', () => {
  it('keeps the skeleton while auth is settling even with no quest yet', () => {
    expect(
      spaceQuestDetailViewState({
        fetchReady: false,
        isLoading: false,
        error: undefined,
        quest: undefined,
        questDetailSlug: 'soil',
      }),
    ).toBe('loading');
  });

  it('does not treat an empty cache without an error as a failed load', () => {
    expect(
      spaceQuestDetailViewState({
        fetchReady: true,
        isLoading: false,
        error: undefined,
        quest: undefined,
        questDetailSlug: 'soil',
      }),
    ).toBe('loading');
  });

  it('shows the error banner only after a real fetch failure', () => {
    expect(
      spaceQuestDetailViewState({
        fetchReady: true,
        isLoading: false,
        error: new Error('Failed to load quest'),
        quest: undefined,
        questDetailSlug: 'soil',
      }),
    ).toBe('error');
  });

  it('is ready when the quest is present', () => {
    expect(
      spaceQuestDetailViewState({
        fetchReady: true,
        isLoading: false,
        error: undefined,
        quest: { slug: 'soil' },
        questDetailSlug: 'soil',
      }),
    ).toBe('ready');
  });

  it('shows the error banner when the slug cannot be fetched (draft chat)', () => {
    expect(spaceQuestDetailSlug('draft:42')).toBeNull();
    expect(
      spaceQuestDetailViewState({
        fetchReady: true,
        isLoading: false,
        error: undefined,
        quest: undefined,
        questDetailSlug: spaceQuestDetailSlug('draft:42'),
      }),
    ).toBe('error');
  });
});
