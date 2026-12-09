import { describe, expect, it } from 'vitest';

import {
  isVisibleMessage,
  mentionedAccounts,
  projectDiscussion,
  readRoomMessage,
  withoutMatrixIds,
} from '../signal-discussion/messages';
import { CALL_CAPTURE_NOTICE_TYPE } from '../../matrix/client/hooks/call-capture-consent';

const ANA = '@prod_privy_did_privy_ana:matrix.example';
const BEN = '@prod_privy_did_privy_ben:matrix.example';

const message = (
  id: string,
  content: Record<string, unknown>,
  over: Record<string, unknown> = {},
) => ({
  type: 'm.room.message',
  event_id: id,
  sender: ANA,
  origin_server_ts: 1_000,
  content: { msgtype: 'm.text', ...content },
  ...over,
});
const edit = (
  id: string,
  target: string,
  body: string,
  over: Record<string, unknown> = {},
) =>
  message(
    id,
    {
      body: `* ${body}`,
      'm.new_content': { msgtype: 'm.text', body },
      'm.relates_to': { rel_type: 'm.replace', event_id: target },
    },
    over,
  );
const bodies = (events: unknown[]) =>
  projectDiscussion(events).messages.map((m) => [m.id, m.body]);

describe('projectDiscussion', () => {
  it('keeps the order it was given and skips what is not a message', () => {
    expect(
      bodies([
        message('$2', { body: 'second' }),
        { type: 'm.room.member', event_id: '$m', sender: ANA, content: {} },
        null,
        'x',
        message('$1', { body: 'first' }),
        message('$1', { body: 'first again' }),
      ]),
    ).toEqual([
      ['$2', 'second'],
      ['$1', 'first'],
    ]);
  });

  it('orders by the time sent, whatever order the homeserver used', () => {
    const at = (id: string, ts: number) =>
      message(id, { body: id }, { origin_server_ts: ts });
    const { messages, order } = projectDiscussion([
      at('$b', 2_000),
      at('$d', 4_000),
      at('$a', 1_000),
      at('$c', 3_000),
    ]);
    expect(messages.map((m) => m.id)).toEqual(['$d', '$c', '$b', '$a']);
    expect(order).toEqual(['$d', '$c', '$b', '$a']);
  });

  it('applies the latest edit of the author, and only the author', () => {
    const { messages } = projectDiscussion([
      edit('$e3', '$1', 'planted by someone else', {
        sender: BEN,
        origin_server_ts: 9_000,
      }),
      edit('$e2', '$1', 'final', { origin_server_ts: 3_000 }),
      edit('$e1', '$1', 'draft', { origin_server_ts: 2_000 }),
      message('$1', { body: 'typo' }),
    ]);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      id: '$1',
      body: 'final',
      edited: true,
    });
  });

  it('ignores a deleted edit, and an edit whose message is not here', () => {
    const { messages, order } = projectDiscussion([
      edit('$e1', '$1', 'gone', { unsigned: { redacted_because: {} } }),
      edit('$e0', '$elsewhere', 'orphan'),
      message('$1', { body: 'kept' }),
    ]);
    expect(messages.map((m) => [m.body, m.edited])).toEqual([['kept', false]]);
    expect(order).toEqual(['$e1', '$e0', '$1']);
  });

  it('skips deleted messages (marked or emptied) but keeps their place', () => {
    const { messages, order } = projectDiscussion([
      message('$3', { body: 'x' }, { unsigned: { redacted_because: {} } }),
      {
        type: 'm.room.message',
        event_id: '$2',
        sender: ANA,
        origin_server_ts: 1_000,
        content: {},
      },
      message('$1', { body: 'kept' }),
    ]);
    expect(messages.map((m) => m.id)).toEqual(['$1']);
    expect(order).toEqual(['$3', '$2', '$1']);
  });

  it('skips what the app hides', () => {
    expect(
      bodies([message('$1', { body: 'x', [CALL_CAPTURE_NOTICE_TYPE]: true })]),
    ).toEqual([]);
  });

  it('drops the quoted reply block, which names the author’s account', () => {
    const { messages } = projectDiscussion([
      message('$2', {
        body: `> <${BEN}> the first line\n> more\n\nI agree`,
        'm.relates_to': { 'm.in_reply_to': { event_id: '$1' } },
      }),
    ]);
    expect(messages[0]).toMatchObject({ body: 'I agree', replyTo: '$1' });
  });

  it('keeps a quote the author wrote in a reply', () => {
    const { messages } = projectDiscussion([
      message('$2', {
        body: '> Cost estimate\n\nI agree',
        'm.relates_to': { 'm.in_reply_to': { event_id: '$1' } },
      }),
    ]);
    expect(messages[0]?.body).toBe('> Cost estimate\n\nI agree');
  });

  it('two edits at the same moment: the larger event id wins, in either order', () => {
    const a = edit('$a', '$1', 'a');
    const b = edit('$b', '$1', 'b');
    const original = message('$1', { body: 'x' });
    expect(bodies([a, b, original])).toEqual([['$1', 'b']]);
    expect(bodies([b, a, original])).toEqual([['$1', 'b']]);
  });

  it('a message type that names an inherited property is not an attachment', () => {
    const { messages } = projectDiscussion([
      message('$2', {
        msgtype: 'm.image',
        body: 'a.png',
        'org.hypha.media_bundle': [{ msgtype: 'toString' }],
      }),
      message('$1', { msgtype: 'constructor', body: 'text' }),
    ]);
    expect(messages.map((m) => [m.body, m.attachments])).toEqual([
      ['', { image: 1, video: 0, audio: 0, file: 1 }],
      ['text', { image: 0, video: 0, audio: 0, file: 0 }],
    ]);
  });

  it('counts attachments by kind; a file name is not text, a caption is', () => {
    const { messages } = projectDiscussion([
      message('$3', {
        msgtype: 'm.image',
        body: 'Look at this',
        filename: 'a.png',
        'org.hypha.media_bundle': [
          { msgtype: 'm.file' },
          { msgtype: 'm.image' },
          { msgtype: 'm.unknown' },
        ],
      }),
      message('$2', { msgtype: 'm.file', body: 'b.pdf', filename: 'b.pdf' }),
      message('$1', { msgtype: 'm.audio', body: 'c.ogg' }),
    ]);
    expect(messages.map((m) => [m.body, m.attachments])).toEqual([
      ['Look at this', { image: 2, video: 0, audio: 0, file: 2 }],
      ['', { image: 0, video: 0, audio: 0, file: 1 }],
      ['', { image: 0, video: 0, audio: 1, file: 0 }],
    ]);
  });

  it('an edit, a deleted message and a hidden one cannot be replied to', () => {
    const visible = (e: unknown) => isVisibleMessage(readRoomMessage(e)!);
    expect(visible(message('$1', { body: 'x' }))).toBe(true);
    expect(visible(edit('$2', '$1', 'y'))).toBe(false);
    expect(
      visible(
        message('$3', { body: 'x' }, { unsigned: { redacted_because: {} } }),
      ),
    ).toBe(false);
  });
});

describe('withoutMatrixIds', () => {
  const nameOf = (id: string) => (id === BEN ? 'Ben Example' : null);

  it('names known members and calls the others @member', () => {
    expect(mentionedAccounts(`hi ${BEN} and ${ANA}`)).toEqual([BEN, ANA]);
    expect(withoutMatrixIds(`hi ${BEN} and ${ANA}, ok?`, nameOf)).toBe(
      'hi @Ben Example and @member, ok?',
    );
  });

  it.each([
    ['an account with odd characters', 'see @we+ird!:matrix.example please'],
    ['a bare bridged account', 'ask prod_privy_did_privy_secretid about it'],
    ['a bare bridged handle', 'ask @prev_privy_did_privy_secretid'],
    ['an account id', 'id did:privy:secretid here'],
    ['a port', 'see @x:matrix.example:8448 now'],
  ])('removes %s', (_name, text) => {
    const out = withoutMatrixIds(text, () => null);
    expect(out).toContain('@member');
    expect(out).not.toMatch(/matrix\.example|secretid/);
  });

  it('a profile name that looks like an account is not used', () => {
    expect(withoutMatrixIds(BEN, () => 'x:matrix.example')).toBe('@member');
  });

  it('leaves ordinary text alone', () => {
    const text = 'Meet at 10:30, mail a@b.example, see #3 and 50% @ home';
    expect(withoutMatrixIds(text, () => null)).toBe(text);
  });
});
