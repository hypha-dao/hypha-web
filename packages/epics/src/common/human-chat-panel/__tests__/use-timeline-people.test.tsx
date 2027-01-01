// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const SELF = '@prod_privy_did_privy_self:example.org';
const ADA = '@prod_privy_did_privy_ada:example.org';
const BEN = '@prod_privy_did_privy_ben:example.org';
const CY = '@prod_privy_did_privy_cy:example.org';
const BOT = '@hypha_bot:example.org';
const RENDER_LIMIT = 25;

type Person = {
  sub: string;
  name: string;
  surname: string;
  nickname: string;
  avatarUrl: string | null;
};

const world = vi.hoisted(() => ({
  people: [] as Array<{
    sub: string;
    name: string;
    surname: string;
    nickname: string;
    avatarUrl: string | null;
  }>,
  lookedUp: [] as string[][],
}));

vi.mock('@hypha-platform/core/client', () => ({
  // As the real hook does: a new Map on every render, whatever it holds.
  usePeopleBySubs: ({ subs }: { subs?: readonly string[] | null }) => {
    world.lookedUp.push([...(subs ?? [])]);
    return {
      peopleBySub: new Map(world.people.map((person) => [person.sub, person])),
      pendingSubs: new Set<string>(),
      isLoading: false,
    };
  },
}));

import { useTimelinePeople, type TimelinePerson } from '../use-timeline-people';

const person = (id: string, name: string, surname: string): Person => ({
  sub: `did:privy:${id}`,
  name,
  surname,
  nickname: '',
  avatarUrl: `https://img.example/${id}.png`,
});

const NOBODY = new Map<string, string>();

type Message = {
  senderMatrixId: string;
  senderName?: string;
  parts: { type: 'text'; text: string }[];
};

const MENTION: Message[] = [
  {
    senderMatrixId: ADA,
    parts: [{ type: 'text', text: `${SELF} ${BEN} ${CY} ${BOT} please look` }],
  },
];

/**
 * The panel's side: the label resolver depends on the people found, and an
 * effect writes the resolved sender names back into the messages. If the
 * people found were a new Map on every render, that would never end.
 */
function Panel({
  initial,
  enabled,
  namedMatrixUserIds = NOBODY,
  namedSubs = NOBODY,
  seen,
}: {
  initial: Message[];
  enabled?: boolean;
  namedMatrixUserIds?: { has: (matrixUserId: string) => boolean };
  namedSubs?: { has: (sub: string) => boolean };
  seen: ReadonlyMap<string, TimelinePerson>[];
}) {
  const [messages, setMessages] = React.useState(initial);
  const renders = React.useRef(0);
  renders.current += 1;
  if (renders.current > RENDER_LIMIT) {
    throw new Error('the timeline people lookup renders without end');
  }
  const people = useTimelinePeople({
    messages,
    enabled,
    currentUserId: SELF,
    namedMatrixUserIds,
    namedSubs,
  });
  seen.push(people);
  const label = React.useCallback(
    (matrixUserId: string) => {
      const sub = matrixUserId.match(/did_privy_([a-z]+):/)?.[1];
      return (sub && people.get(`did:privy:${sub}`)?.label) || 'Unknown';
    },
    [people],
  );
  React.useEffect(() => {
    // Always a new array, as a relabel that changed a row would return.
    setMessages((current) => {
      const next = current.map((message) => {
        const senderName = label(message.senderMatrixId);
        return senderName === message.senderName
          ? message
          : { ...message, senderName };
      });
      return next.every((message, index) => message === current[index])
        ? current
        : next;
    });
  }, [label]);
  return (
    <ul>
      {[ADA, BEN, CY].map((id) => (
        <li key={id} data-testid={id}>
          {label(id)}
        </li>
      ))}
      <li data-testid="avatar">{people.get('did:privy:ben')?.avatarUrl}</li>
      <li data-testid="sender">{messages[0]?.senderName}</li>
    </ul>
  );
}

const name = (id: string) => screen.getByTestId(id).textContent;

describe('useTimelinePeople', () => {
  beforeEach(() => {
    world.people = [];
    world.lookedUp = [];
  });
  afterEach(() => {
    cleanup();
  });

  it('names the people a thread shows when the roster holds none of them', () => {
    world.people = [
      person('ada', 'Ada', 'Lovelace'),
      person('ben', 'Ben', 'Okri'),
    ];
    render(<Panel initial={MENTION} seen={[]} />);

    expect(name(ADA)).toBe('Ada Lovelace');
    expect(name(BEN)).toBe('Ben Okri');
    expect(name(CY)).toBe('Unknown');
    expect(screen.getByTestId('avatar').textContent).toBe(
      'https://img.example/ben.png',
    );
    expect(screen.getByTestId('sender').textContent).toBe('Ada Lovelace');
    expect(world.lookedUp.at(-1)).toEqual([
      'did:privy:ada',
      'did:privy:ben',
      'did:privy:cy',
    ]);
  });

  it('looks up only the people the roster does not name', () => {
    world.people = [person('cy', 'Cy', 'Twombly')];
    render(
      <Panel
        initial={MENTION}
        namedMatrixUserIds={new Map([[ADA.toLowerCase(), 'Ada Lovelace']])}
        namedSubs={new Map([['did:privy:ben', 'Ben Okri']])}
        seen={[]}
      />,
    );
    expect(world.lookedUp.at(-1)).toEqual(['did:privy:cy']);
    expect(name(CY)).toBe('Cy Twombly');
  });

  it('still looks up a person the roster only stored as Unknown', () => {
    world.people = [person('ben', 'Ben', 'Okri')];
    // The panel's named sets omit Unknown; passing an empty set is that case.
    render(
      <Panel
        initial={MENTION}
        namedMatrixUserIds={new Set()}
        namedSubs={new Set()}
        seen={[]}
      />,
    );
    expect(world.lookedUp.at(-1)).toEqual([
      'did:privy:ada',
      'did:privy:ben',
      'did:privy:cy',
    ]);
    expect(name(BEN)).toBe('Ben Okri');
  });

  it('asks for nobody where the room members are looked up already', () => {
    world.people = [person('ada', 'Ada', 'Lovelace')];
    render(<Panel initial={MENTION} enabled={false} seen={[]} />);
    expect(world.lookedUp.every((subs) => subs.length === 0)).toBe(true);
    expect(name(ADA)).toBe('Unknown');
  });

  it('falls back to the nickname, and skips a profile with no name', () => {
    world.people = [
      { ...person('ada', '', ''), nickname: 'ada' },
      person('ben', '', ''),
    ];
    render(<Panel initial={MENTION} seen={[]} />);
    expect(name(ADA)).toBe('ada');
    expect(name(BEN)).toBe('Unknown');
  });

  it('keeps a control character in a name, and the avatar with it', () => {
    world.people = [
      {
        ...person('ada', 'Ada\u0001Lovelace', ''),
        avatarUrl: 'https://img.example/ada-control.png',
      },
    ];
    const seen: ReadonlyMap<string, TimelinePerson>[] = [];
    render(<Panel initial={MENTION} seen={seen} />);
    const ada = seen.at(-1)?.get('did:privy:ada');
    expect(ada?.label).toBe('Ada\u0001Lovelace');
    expect(ada?.avatarUrl).toBe('https://img.example/ada-control.png');
    expect(name(ADA)).toBe('Ada\u0001Lovelace');
  });

  it('keeps one answer until a name changes, so the panel settles', () => {
    world.people = [person('ada', 'Ada', 'Lovelace')];
    const seen: ReadonlyMap<string, TimelinePerson>[] = [];
    const view = render(<Panel initial={MENTION} seen={seen} />);
    const settled = seen.at(-1);
    expect(settled?.get('did:privy:ada')?.label).toBe('Ada Lovelace');

    view.rerender(<Panel initial={MENTION} seen={seen} />);
    view.rerender(<Panel initial={MENTION} seen={seen} />);
    expect(seen.at(-1)).toBe(settled);

    world.people = [
      person('ada', 'Ada', 'Lovelace'),
      person('ben', 'Ben', 'Okri'),
    ];
    view.rerender(<Panel initial={MENTION} seen={seen} />);
    const named = seen.at(-1);
    expect(named).not.toBe(settled);
    expect(name(BEN)).toBe('Ben Okri');
    view.rerender(<Panel initial={MENTION} seen={seen} />);
    expect(seen.at(-1)).toBe(named);
  });
});

describe('chat panel names', () => {
  const panel = readFileSync(
    resolve(__dirname, '../../human-right-panel.tsx'),
    'utf8',
  );

  it('looks up the timeline people outside direct chats and pipeline threads', () => {
    expect(panel).toMatch(
      /const timelinePeopleBySub = useTimelinePeople\(\{\s*messages,\s*enabled: !isDirectConversation && !isPipelineThread && rosterSettled,\s*currentUserId,\s*namedMatrixUserIds: namedRosterMatrixUserIds,\s*namedSubs: namedRosterSubs,/,
    );
  });

  it('does not treat Unknown as a name the roster already has', () => {
    expect(panel).toContain("const unknownMemberLabel = t('unknownMember');");
    expect(panel).toContain(
      'looksLikePlaceholderMemberLabel(label, unknownMemberLabel)',
    );
    expect(panel).toMatch(
      /if \(!pickUserVisibleMemberLabel\(id, label\)\) continue;/,
    );
    expect(panel).toContain(
      'looksLikePlaceholderMemberLabel(visibleRoster, unknownMemberLabel)',
    );
    expect(panel).toContain(
      'looksLikePlaceholderMemberLabel(visibleBySub, unknownMemberLabel)',
    );
  });

  it('waits for the space roster, and for nothing when the thread has no space', () => {
    expect(panel).toMatch(
      /const rosterSettled =\s*!spaceSlug\?\.trim\(\) \|\|\s*\(!isSpaceLoading && !isSpaceRosterLoading && !rosterMatrixIdsLoading\);/,
    );
  });

  it('names them after the roster and before the Matrix profile', () => {
    const resolver = panel.slice(
      panel.indexOf('const resolveMemberLabel = useCallback('),
      panel.indexOf('const resolveMemberAvatar = useCallback('),
    );
    const roster = resolver.indexOf('personLabelByPrivySub.get(localpartSub)');
    const timeline = resolver.indexOf(
      'timelinePeopleBySub.get(localpartSub)?.label',
    );
    const profile = resolver.indexOf('matrixProfileLabelByUserId[userId]');
    const unknown = resolver.indexOf("t('unknownMember')", profile);
    expect(roster).toBeGreaterThan(-1);
    expect(timeline).toBeGreaterThan(roster);
    expect(profile).toBeGreaterThan(timeline);
    expect(unknown).toBeGreaterThan(profile);
    expect(resolver).toMatch(/\n\s+timelinePeopleBySub,\n\s+\],\n\s+\);/);
  });

  it('uses their Hypha picture too', () => {
    expect(panel).toContain('timelinePeopleBySub.get(localpartSub)?.avatarUrl');
  });
});
