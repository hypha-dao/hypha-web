// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const MXID = '@prod_privy_did_privy_cmh0rv92y0040abc:matrix.hypha.earth';
const SUB = 'did:privy:cmh0rv92y0040abc';
const ROSTER_NAME = 'Ada Lovelace';
const STALE_LINK = 'Stale Matrix Link';
const CURRENT_NAME = 'Ada King';
const BACKSLASH_PLAIN = 'keep \\\\ and file\\.txt please';
const BACKSLASH_HTML = '<p>keep \\\\ here</p>';
const INVALID_ANGLE = 'see <@foo> please';
const ESCAPED =
  '@prod\\_privy\\_did\\_privy\\_cmh0rv92y0040abc:matrix.hypha.earth';
const BRACKETED = `<@${MXID.replace(/^@/, '')}>`;

const world = vi.hoisted(() => ({
  peopleBySub: new Map<
    string,
    {
      sub: string;
      name: string;
      surname: string;
      nickname: string;
      avatarUrl: string | null;
      email?: string;
    }
  >(),
  peopleLookups: [] as string[][],
  personBySubCalls: [] as Array<string | undefined>,
}));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => {
    if (key === 'unknownMember') return 'Unknown';
    if (key === 'agentMentionLabel') return 'AI Agents';
    if (key === 'you') return 'You';
    return key;
  },
  useFormatter: () => ({
    dateTime: () => '',
    number: () => '',
  }),
}));

vi.mock('@hypha-platform/core/client', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@hypha-platform/core/client')
  >();
  return {
    ...actual,
    useMatrix: () => ({ client: null }),
    usePersonBySub: ({ sub }: { sub?: string }) => {
      world.personBySubCalls.push(sub);
      return { person: null, isLoading: false };
    },
    usePeopleBySubs: ({ subs }: { subs?: readonly string[] | null }) => {
      world.peopleLookups.push([...(subs ?? [])]);
      return {
        peopleBySub: new Map(world.peopleBySub),
        pendingSubs: new Set<string>(),
        isLoading: false,
      };
    },
    useUserPrivyIdByMatrixId: () => ({
      privyUserId: undefined,
      isLoading: false,
    }),
  };
});

vi.mock('../human-chat-panel-message-overflow', () => ({
  HumanChatPanelMessageOverflow: ({
    children,
  }: {
    children: (slot: null) => React.ReactNode;
  }) => children(null),
  pushRecentChatReaction: () => undefined,
}));

vi.mock('../human-chat-panel-emoji-picker', () => ({
  HumanChatPanelEmojiPicker: ({ children }: { children: React.ReactNode }) =>
    children,
}));

import {
  HumanChatPanelMessageBubble,
  renderTextWithMentions,
} from '../human-chat-panel-message-bubble';

const sentAt = new Date(2026, 5, 15, 11, 32, 0, 0);
const BUBBLE_SOURCE = readFileSync(
  resolve(__dirname, '../human-chat-panel-message-bubble.tsx'),
  'utf8',
);

function mxidMentionPillSource(): string {
  const start = BUBBLE_SOURCE.indexOf('function MxidMentionPill');
  const end = BUBBLE_SOURCE.indexOf('export function renderTextWithMentions');
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return BUBBLE_SOURCE.slice(start, end);
}

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  world.peopleBySub.clear();
  world.peopleLookups = [];
  world.personBySubCalls = [];
});

describe('MxidMentionPill privacy', () => {
  it('never calls getPersonBySub or usePersonBySub', () => {
    const pill = mxidMentionPillSource();
    expect(pill).toMatch(/usePeopleBySubs/);
    expect(pill).toMatch(/mentionPersonFromPeopleBySub/);
    expect(pill).not.toMatch(/usePersonBySub/);
    expect(pill).not.toMatch(/getPersonBySub/);
    const helperStart = BUBBLE_SOURCE.indexOf(
      'function mentionPersonFromPeopleBySub',
    );
    const helper = BUBBLE_SOURCE.slice(
      helperStart,
      BUBBLE_SOURCE.indexOf('function chatMentionPillClass'),
    );
    expect(helper).toMatch(/name: person\.name/);
    expect(helper).toMatch(/surname: person\.surname/);
    expect(helper).toMatch(/nickname: person\.nickname/);
    expect(helper).toMatch(/avatarUrl: person\.avatarUrl/);
  });

  it('looks people up by sub without calling usePersonBySub', () => {
    world.peopleBySub.set(SUB, {
      sub: SUB,
      name: CURRENT_NAME,
      surname: '',
      nickname: '',
      avatarUrl: 'https://img.example/ada.png',
      email: 'secret-email-sentinel@example.test',
    });
    const { container } = render(
      <>{renderTextWithMentions(`Hi ${MXID}`, () => '')}</>,
    );
    expect(world.personBySubCalls).toEqual([]);
    expect(world.peopleLookups.some((subs) => subs.includes(SUB))).toBe(true);
    expect(container.textContent).toContain(`@${CURRENT_NAME}`);
    expect(container.textContent).not.toContain('secret-email-sentinel');
  });
});

describe('MxidMentionPill roster vs mention link text', () => {
  it('prefers the roster name when it differs from the matrix.to link text', () => {
    render(
      <HumanChatPanelMessageBubble
        grouped={false}
        isTouchComposer
        resolveMatrixMemberLabel={(id) => (id === MXID ? ROSTER_NAME : '')}
        message={{
          id: 'event-roster-vs-link',
          role: 'member',
          senderName: 'Sender',
          senderMatrixId: '@sender:hs',
          timestamp: sentAt,
          parts: [{ type: 'text', text: 'please review' }],
          formattedContentHtml: `<a href="https://matrix.to/#/${MXID}">${STALE_LINK}</a> please review`,
        }}
      />,
    );
    expect(screen.getByText(`@${ROSTER_NAME}`)).toBeTruthy();
    expect(screen.queryByText(new RegExp(STALE_LINK))).toBeNull();
    expect(world.peopleLookups.every((subs) => !subs.includes(SUB))).toBe(true);
  });

  it('still looks up a Hypha profile when only the link text is a name', () => {
    world.peopleBySub.set(SUB, {
      sub: SUB,
      name: CURRENT_NAME,
      surname: '',
      nickname: '',
      avatarUrl: null,
    });
    render(
      <HumanChatPanelMessageBubble
        grouped={false}
        isTouchComposer
        resolveMatrixMemberLabel={() => 'Unknown'}
        message={{
          id: 'event-stale-link-lookup',
          role: 'member',
          senderName: 'Sender',
          senderMatrixId: '@sender:hs',
          timestamp: sentAt,
          parts: [{ type: 'text', text: 'please review' }],
          formattedContentHtml: `<a href="https://matrix.to/#/${MXID}">${STALE_LINK}</a> please review`,
        }}
      />,
    );
    expect(world.peopleLookups.some((subs) => subs.includes(SUB))).toBe(true);
    expect(screen.getByText(`@${CURRENT_NAME}`)).toBeTruthy();
    expect(screen.queryByText(new RegExp(STALE_LINK))).toBeNull();
  });
});

describe('renderTextWithMentions token-only normalize', () => {
  it('leaves literal backslashes in plain text and HTML byte-for-byte', () => {
    const { container: plain } = render(
      <>{renderTextWithMentions(BACKSLASH_PLAIN, () => '')}</>,
    );
    expect(plain.textContent).toBe(BACKSLASH_PLAIN);
    const { container: html } = render(
      <>{renderTextWithMentions(BACKSLASH_HTML, () => '')}</>,
    );
    expect(html.textContent).toBe(BACKSLASH_HTML);
  });

  it('leaves invalid angle-bracket text, including the brackets', () => {
    const { container } = render(
      <>{renderTextWithMentions(INVALID_ANGLE, () => '')}</>,
    );
    expect(container.textContent).toBe(INVALID_ANGLE);
    expect(container.querySelector('.mention-pill')).toBeNull();
    expect(container.textContent).toContain('<@foo>');
  });

  it('does not put ">" in a local @name pill', () => {
    const { container } = render(
      <>{renderTextWithMentions('hello @alice> world', () => '')}</>,
    );
    const pills = [...container.querySelectorAll('.mention-pill')];
    expect(pills.map((el) => el.textContent)).toEqual(['@alice']);
    for (const pill of pills) {
      expect(pill.textContent).not.toContain('>');
    }
    expect(container.textContent).toBe('hello @alice> world');
  });

  it('still pills a plain @name next to invalid angle-bracket text', () => {
    const { container } = render(
      <>{renderTextWithMentions('see <@foo> @alice please', () => '')}</>,
    );
    expect(container.textContent).toBe('see <@foo> @alice please');
    expect(container.textContent).toContain('<@foo>');
    const pills = [...container.querySelectorAll('.mention-pill')];
    expect(pills.map((el) => el.textContent)).toEqual(['@alice']);
    for (const pill of pills) {
      expect(pill.textContent).not.toContain('>');
    }
  });

  it('turns escaped and bracketed mentions into pills and keeps surrounding text', () => {
    world.peopleBySub.set(SUB, {
      sub: SUB,
      name: CURRENT_NAME,
      surname: '',
      nickname: '',
      avatarUrl: null,
    });
    const { container: escaped } = render(
      <>{renderTextWithMentions(`hi ${ESCAPED} keep \\\\`, () => '')}</>,
    );
    expect(escaped.textContent).toBe(`hi @${CURRENT_NAME} keep \\\\`);
    expect(escaped.querySelector('.mention-pill')?.textContent).toBe(
      `@${CURRENT_NAME}`,
    );

    const { container: bracketed } = render(
      <>{renderTextWithMentions(`${BRACKETED} said hi`, () => '')}</>,
    );
    expect(bracketed.textContent).toBe(`@${CURRENT_NAME} said hi`);
    expect(bracketed.querySelector('.mention-pill')?.textContent).toBe(
      `@${CURRENT_NAME}`,
    );
  });
});
