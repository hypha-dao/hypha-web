// @vitest-environment jsdom

import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Person } from '@hypha-platform/core/client';

type BatchPerson = {
  id: number;
  sub: string;
  name: string | null;
  surname: string | null;
  nickname: string | null;
  slug: string | null;
  avatarUrl: string | null;
};

const lookups = vi.hoisted(() => ({
  /** Subs asked for in one batched request, per render. */
  batches: [] as string[][],
  /** Subs and Matrix ids asked for one row at a time. */
  single: [] as string[],
  people: new Map<string, unknown>(),
  settled: false,
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: () => 'en',
  useFormatter: () => ({ dateTime: () => '', number: () => '' }),
}));

vi.mock('@hypha-platform/authentication', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useAuthentication: () => ({ user: { id: 'me' }, isAuthenticated: true }),
}));

vi.mock('@hypha-platform/core/client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useJwt: () => ({ jwt: 'token', isLoadingJwt: false }),
  useMatrix: () => ({ client: null }),
  // Row-level lookups never answer: a row that waits for one stays disabled.
  usePersonBySub: ({ sub }: { sub?: string }) => {
    if (sub) lookups.single.push(sub);
    return { person: undefined, isLoading: Boolean(sub) };
  },
  useUserPrivyIdByMatrixId: ({ matrixUserId }: { matrixUserId?: string }) => {
    if (matrixUserId) lookups.single.push(matrixUserId);
    return { privyUserId: undefined, isLoading: Boolean(matrixUserId) };
  },
  usePeopleBySubs: ({ subs }: { subs?: readonly string[] | null }) => {
    const asked = [...(subs ?? [])];
    if (asked.length > 0) lookups.batches.push(asked);
    const pendingSubs = new Set(
      lookups.settled ? [] : asked.filter((sub) => !lookups.people.has(sub)),
    );
    return {
      peopleBySub: lookups.people as Map<string, BatchPerson>,
      pendingSubs,
      isLoading: pendingSubs.size > 0,
    };
  },
}));

import { TooltipProvider } from '@hypha-platform/ui';
import {
  buildSpaceRosterMentionCandidates,
  mentionCandidatesForPersonTeam,
} from '../build-space-roster-mention-candidates';
import {
  HumanChatPanelChatBar,
  type ChatMentionCandidate,
} from '../human-chat-panel-chat-bar';
import { MENTION_DISPLAY_ZWSP } from '../human-chat-display-mention';
import { shortenMatrixIdForDisplay } from '../matrix-room-member-display';

const ADA_ID = '@prod_privy_did_privy_ada:example.org';
const ALAN_ID = '@prod_privy_did_privy_alan:example.org';
const ADA_SUB = 'did:privy:ada';
const ALAN_SUB = 'did:privy:alan';

function person(id: number, name: string, surname: string): Person {
  return {
    id,
    name,
    surname,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };
}

function batchPerson(sub: string, name: string, surname: string): BatchPerson {
  return {
    id: 1,
    sub,
    name,
    surname,
    nickname: null,
    slug: null,
    avatarUrl: null,
  };
}

const onChange = vi.fn();

function Composer({
  candidates,
  ...mentionProps
}: { candidates: ChatMentionCandidate[] } & Pick<
  React.ComponentProps<typeof HumanChatPanelChatBar>,
  'getMentionComposerLabel' | 'onMergeMentionDisplayLabel'
>) {
  const [value, setValue] = React.useState('');
  return (
    <TooltipProvider>
      <HumanChatPanelChatBar
        value={value}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
        onSend={vi.fn()}
        mentionCandidates={candidates}
        {...mentionProps}
      />
    </TooltipProvider>
  );
}

function openPicker(candidates: ChatMentionCandidate[]) {
  const view = render(<Composer candidates={candidates} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '@' } });
  onChange.mockClear();
  return view;
}

const rows = () => screen.getAllByRole('option') as HTMLButtonElement[];

/** Room members the space roster has not mapped yet: the label is a raw id. */
const unmapped: ChatMentionCandidate[] = [
  { userId: ADA_ID, displayLabel: ADA_ID },
  { userId: ALAN_ID, displayLabel: ALAN_ID },
];

beforeEach(() => {
  lookups.batches.length = 0;
  lookups.single.length = 0;
  lookups.people.clear();
  lookups.settled = false;
  onChange.mockClear();
  // jsdom has no matchMedia; the composer asks it for the phone layout.
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('@ picker rows', () => {
  it('lets roster people be picked at once, without any profile lookup', () => {
    openPicker(
      buildSpaceRosterMentionCandidates({
        spaceMembers: [
          person(1, 'Ada', 'Lovelace'),
          person(2, 'Alan', 'Turing'),
        ],
        personIdToMatrixUserId: { 1: ADA_ID, 2: ALAN_ID },
        unknownLabel: 'unknownMember',
      }),
    );

    expect(rows().map((row) => row.title)).toEqual([
      'Ada Lovelace',
      'Alan Turing',
    ]);
    expect(rows().every((row) => !row.disabled)).toBe(true);
    expect(rows().some((row) => row.hasAttribute('aria-busy'))).toBe(false);
    expect(lookups.batches).toEqual([]);
    expect(lookups.single).toEqual([]);

    fireEvent.click(rows()[0]!);
    expect(onChange).toHaveBeenCalledWith(
      `@${MENTION_DISPLAY_ZWSP}Ada Lovelace `,
    );
  });

  it('resolves unmapped members in one batch, not one lookup per row', () => {
    const { rerender } = openPicker(unmapped);

    // No name yet: never offer a raw Matrix id.
    expect(rows().every((row) => row.disabled)).toBe(true);
    expect(lookups.batches.at(-1)).toEqual([ADA_SUB, ALAN_SUB]);
    expect(lookups.single).toEqual([]);

    lookups.people.set(ADA_SUB, batchPerson(ADA_SUB, 'Ada', 'Lovelace'));
    lookups.people.set(ALAN_SUB, batchPerson(ALAN_SUB, 'Alan', 'Turing'));
    rerender(<Composer candidates={[...unmapped]} />);

    expect(rows().map((row) => row.title)).toEqual([
      'Ada Lovelace',
      'Alan Turing',
    ]);
    expect(rows().every((row) => !row.disabled)).toBe(true);
    expect(lookups.single).toEqual([]);
  });

  it('lets a named member be picked while the profile is still loading', () => {
    openPicker([
      { userId: ADA_ID, displayLabel: 'Ada' },
      { userId: '@alan:example.org', displayLabel: 'Alan' },
    ]);

    expect(rows().map((row) => row.getAttribute('aria-busy'))).toEqual([
      'true',
      'true',
    ]);
    expect(rows().every((row) => !row.disabled)).toBe(true);

    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(`@${MENTION_DISPLAY_ZWSP}Ada `);
  });

  it('keeps an unknown member blocked until the lookup settles', () => {
    openPicker([{ userId: ADA_ID, displayLabel: 'unknownMember' }]);

    expect(rows()[0]!.disabled).toBe(true);
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([
    ['a dev-prefixed id', '@dev_privy_did_privy_ada:example.org'],
    ['a long id', '@a-very-long-localpart-without-a-name:example.org'],
  ])('keeps %s blocked while only its short form is known', (_name, userId) => {
    const displayLabel = shortenMatrixIdForDisplay(userId);
    expect(displayLabel).toContain('…');
    openPicker([{ userId, displayLabel }]);

    expect(rows()[0]!.disabled).toBe(true);
    fireEvent.click(rows()[0]!);
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('unblocks a dev-prefixed id once its profile name loads', () => {
    const userId = '@dev_privy_did_privy_ada:example.org';
    const candidates = [
      { userId, displayLabel: shortenMatrixIdForDisplay(userId) },
    ];
    const { rerender } = openPicker(candidates);
    lookups.people.set(ADA_SUB, batchPerson(ADA_SUB, 'Ada', 'Lovelace'));
    rerender(<Composer candidates={[...candidates]} />);

    expect(rows()[0]!.disabled).toBe(false);
    fireEvent.click(rows()[0]!);
    expect(onChange).toHaveBeenCalledWith(
      `@${MENTION_DISPLAY_ZWSP}Ada Lovelace `,
    );
  });

  it('reports the inserted token label along with the picked name', () => {
    const onMerge = vi.fn();
    render(
      <Composer
        candidates={[{ userId: ADA_ID, displayLabel: 'Ada' }]}
        getMentionComposerLabel={() => 'Ada (2)'}
        onMergeMentionDisplayLabel={onMerge}
      />,
    );
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '@' } });
    fireEvent.click(rows()[0]!);

    expect(onChange).toHaveBeenLastCalledWith(
      `@${MENTION_DISPLAY_ZWSP}Ada (2) `,
    );
    expect(onMerge).toHaveBeenCalledWith(ADA_ID, 'Ada', 'Ada (2)');
  });

  it('falls back to the row lookup when the batch did not find the person', () => {
    lookups.settled = true;
    openPicker([{ userId: ADA_ID, displayLabel: ADA_ID }]);

    expect(lookups.single).toContain(ADA_SUB);
  });
});

describe('mentionCandidatesForPersonTeam', () => {
  it('marks only teammates with a loaded profile as loaded', () => {
    const team = mentionCandidatesForPersonTeam({
      spaceMembers: [person(1, 'Ada', 'Lovelace')],
      teamPersonIds: [1, 2],
      personIdToMatrixUserId: { 1: ADA_ID, 2: ALAN_ID },
      currentUserId: null,
      unknownLabel: 'unknownMember',
    });

    expect(team.map((row) => [row.userId, Boolean(row.profileLoaded)])).toEqual(
      [
        [ADA_ID, true],
        [ALAN_ID, false],
      ],
    );
  });
});
