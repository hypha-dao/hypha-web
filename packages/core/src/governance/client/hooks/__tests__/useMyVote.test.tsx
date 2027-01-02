// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Voter = { address: string; vote: 'yes' | 'no' };

const state = vi.hoisted(() => ({
  me: {
    person: undefined as { address?: string } | null | undefined,
    isLoading: false,
  },
  voters: {
    voters: undefined as Voter[] | undefined,
    isLoading: false,
    error: undefined as Error | undefined,
    mutate: () => Promise.resolve(undefined),
  },
  /** The slug each render asked the voters of (`undefined`: no request). */
  askedFor: [] as (string | undefined)[],
}));

vi.mock('@hypha-platform/core/client', () => ({
  useMe: () => state.me,
  useProposalVoters: (slug?: string) => {
    state.askedFor.push(slug);
    // No key, no request: SWR reports nothing for it.
    return slug
      ? state.voters
      : { ...state.voters, voters: undefined, isLoading: false };
  },
}));

import { useMyVote } from '../useMyVote';

const ME = '0xAbCd00000000000000000000000000000000Me01';
const OTHER = '0x9999000000000000000000000000000000000099';

describe('useMyVote', () => {
  beforeEach(() => {
    state.me = { person: undefined, isLoading: false };
    state.voters = {
      voters: undefined,
      isLoading: false,
      error: undefined,
      mutate: () => Promise.resolve(undefined),
    };
    state.askedFor = [];
  });
  afterEach(cleanup);

  it('asks for the voters while the profile is still loading', () => {
    state.me = { person: undefined, isLoading: true };
    state.voters.isLoading = true;
    const { result } = renderHook(() => useMyVote('doc-slug'));

    expect(state.askedFor).toEqual(['doc-slug']);
    // Reported as before: nothing until the member's address is known.
    expect(result.current.myVote).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeUndefined();
  });

  it('finds the vote as soon as both the profile and the voters are there', () => {
    state.me = { person: undefined, isLoading: true };
    state.voters.voters = [
      { address: OTHER, vote: 'no' },
      { address: ME.toLowerCase(), vote: 'yes' },
    ];
    const { result, rerender } = renderHook(() => useMyVote('doc-slug'));
    expect(result.current.myVote).toBeNull();

    state.me = { person: { address: ME }, isLoading: false };
    rerender();
    expect(result.current.myVote).toBe('yes');
    expect(result.current.isLoading).toBe(false);
    // The same request throughout: the profile arriving starts no second one.
    expect(new Set(state.askedFor)).toEqual(new Set(['doc-slug']));
  });

  it('makes no request for a visitor who is signed out', () => {
    state.me = { person: undefined, isLoading: false };
    const { result } = renderHook(() => useMyVote('doc-slug'));

    expect(state.askedFor).toEqual([undefined]);
    expect(result.current).toMatchObject({
      myVote: null,
      isLoading: false,
      error: undefined,
    });
  });

  it('makes no request for an account with no profile or no address', () => {
    state.me = { person: null, isLoading: false };
    renderHook(() => useMyVote('doc-slug'));
    state.me = { person: {}, isLoading: false };
    renderHook(() => useMyVote('doc-slug'));
    expect(state.askedFor).toEqual([undefined, undefined]);
  });

  it('makes no request without a proposal', () => {
    state.me = { person: { address: ME }, isLoading: false };
    renderHook(() => useMyVote(undefined));
    expect(state.askedFor).toEqual([undefined]);
  });

  it('reports loading and errors of the voters once the address is known', () => {
    state.me = { person: { address: ME }, isLoading: false };
    state.voters.isLoading = true;
    const { result, rerender } = renderHook(() => useMyVote('doc-slug'));
    expect(result.current).toMatchObject({ myVote: null, isLoading: true });

    const failure = new Error('voters failed');
    state.voters = { ...state.voters, isLoading: false, error: failure };
    rerender();
    expect(result.current).toMatchObject({
      myVote: null,
      isLoading: false,
      error: failure,
    });
  });

  it('reports no vote for a member who has not voted', () => {
    state.me = { person: { address: ME }, isLoading: false };
    state.voters.voters = [{ address: OTHER, vote: 'yes' }];
    const { result } = renderHook(() => useMyVote('doc-slug'));
    expect(result.current.myVote).toBeNull();
  });
});
