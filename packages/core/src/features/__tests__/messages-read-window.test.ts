import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { readRoomWindow } from '../messages/read-window';

const ROOM = '!dm:matrix.example';
const ANA = '@prod_privy_did_privy_ana:matrix.example';
const SINCE = 1_000;
const UNTIL = 5_000;
const WINDOW = { sinceMs: SINCE, untilMs: UNTIL };

const message = (
  id: string,
  body: string,
  ts: number,
  over: Record<string, unknown> = {},
) => ({
  type: 'm.room.message',
  event_id: id,
  sender: ANA,
  origin_server_ts: ts,
  content: { msgtype: 'm.text', body },
  ...over,
});

const edit = (id: string, target: string, body: string, ts: number) =>
  message(id, `* ${body}`, ts, {
    content: {
      msgtype: 'm.text',
      body: `* ${body}`,
      'm.new_content': { msgtype: 'm.text', body },
      'm.relates_to': { rel_type: 'm.replace', event_id: target },
    },
  });

const sessionOf = (pages: { chunk: unknown[]; end: string | null }[]) => {
  const messages = vi.fn(
    async (_roomId: string, options: { from?: string }) => {
      const index =
        options.from === undefined
          ? 0
          : pages.findIndex((page) => page.end === options.from) + 1;
      return pages[index] ?? { chunk: [], end: null };
    },
  );
  return { messages };
};

describe('readRoomWindow', () => {
  it('applies an edit that arrived after until to the original in-window message', async () => {
    const session = sessionOf([
      {
        chunk: [
          edit('$e1', '$1', 'fixed', UNTIL + 1_000),
          message('$1', 'typo', SINCE + 500),
        ],
        end: null,
      },
    ]);
    const r = await readRoomWindow(session as never, ROOM, WINDOW, 10);
    expect(r.messages).toHaveLength(1);
    expect(r.messages[0]).toMatchObject({
      id: '$1',
      body: 'fixed',
      edited: true,
    });
    expect(r.truncated).toBe(false);
  });

  it('keeps an in-window message that follows an older-than-since event on the same page', async () => {
    const session = sessionOf([
      {
        chunk: [
          message('$old', 'before', SINCE - 1),
          message('$in', 'inside', SINCE + 1),
        ],
        end: null,
      },
    ]);
    const r = await readRoomWindow(session as never, ROOM, WINDOW, 10);
    expect(r.messages.map((m) => m.id)).toEqual(['$in']);
    expect(r.truncated).toBe(false);
  });

  it('keeps paging after an older-than-since event to find an in-window message', async () => {
    const session = sessionOf([
      { chunk: [message('$old', 'before', SINCE - 1)], end: 't2' },
      { chunk: [message('$in', 'inside', SINCE + 1)], end: null },
    ]);
    const r = await readRoomWindow(session as never, ROOM, WINDOW, 10);
    expect(r.messages.map((m) => m.id)).toEqual(['$in']);
    expect(session.messages).toHaveBeenCalledTimes(2);
    expect(r.truncated).toBe(false);
  });

  it('reports truncated when the remaining budget is filled before the scan finishes', async () => {
    const session = sessionOf([
      {
        chunk: [
          message('$2', 'newer', UNTIL - 1),
          message('$1', 'older', SINCE + 1),
        ],
        end: 't2',
      },
    ]);
    const r = await readRoomWindow(session as never, ROOM, WINDOW, 1);
    expect(r.messages.map((m) => m.id)).toEqual(['$2']);
    expect(r.truncated).toBe(true);
  });

  it('keeps paging when redacted in-window events fill the raw budget', async () => {
    const session = sessionOf([
      {
        chunk: [
          message('$gone', 'hidden', UNTIL - 1, {
            unsigned: { redacted_because: {} },
          }),
        ],
        end: 't2',
      },
      {
        chunk: [message('$in', 'visible', SINCE + 1)],
        end: null,
      },
    ]);
    const r = await readRoomWindow(session as never, ROOM, WINDOW, 1);
    expect(r.messages.map((m) => m.id)).toEqual(['$in']);
    expect(session.messages).toHaveBeenCalledTimes(2);
    expect(r.truncated).toBe(false);
  });

  it('reports truncated when the page budget runs out before the scan finishes', async () => {
    const pages = Array.from({ length: 8 }, (_, i) => ({
      chunk: [message(`$old${i}`, 'before', SINCE - 1)],
      end: `t${i + 1}`,
    }));
    const session = sessionOf(pages);
    const r = await readRoomWindow(session as never, ROOM, WINDOW, 10);
    expect(r.messages).toEqual([]);
    expect(session.messages).toHaveBeenCalledTimes(8);
    expect(r.truncated).toBe(true);
  });
});
