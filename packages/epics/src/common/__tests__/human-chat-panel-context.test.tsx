// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  HumanChatPanelProvider,
  useHumanChatPanel,
} from '../human-chat-panel-context';

const ROOM = '!room:example.org';
const OTHER_ROOM = '!other:example.org';
const EVENT = '$mention-event';

function mountPanel() {
  const setOpen = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <HumanChatPanelProvider open={false} toggle={() => {}} setOpen={setOpen}>
      {children}
    </HumanChatPanelProvider>
  );
  const { result } = renderHook(() => useHumanChatPanel(), { wrapper });
  /** Opens a room the way Home opens a mention. */
  const openChat = (
    roomId: string | null,
    scrollToEventId?: string | null,
    slug = 'room-slug',
  ) =>
    act(() => {
      result.current.openCoherenceChat(
        roomId,
        'Room title',
        slug,
        null,
        null,
        scrollToEventId === undefined ? undefined : { scrollToEventId },
      );
    });
  return { result, setOpen, openChat };
}

afterEach(() => {
  cleanup();
});

describe('HumanChatPanelProvider scroll target', () => {
  it('has no scroll target before anything was opened', () => {
    const { result } = mountPanel();
    expect(result.current.coherenceScrollTarget).toBeNull();
  });

  it('sets the target when a room is opened at a message', () => {
    const { result, setOpen, openChat } = mountPanel();
    openChat(ROOM, EVENT);
    expect(result.current.coherenceScrollTarget).toEqual({
      roomId: ROOM,
      eventId: EVENT,
    });
    expect(result.current.coherenceRoomId).toBe(ROOM);
    expect(result.current.mode).toBe('coherence');
    expect(setOpen).toHaveBeenCalledWith(true);
  });

  it('trims the room id and the event id it keeps', () => {
    const { result, openChat } = mountPanel();
    openChat(`  ${ROOM} `, ` ${EVENT}  `);
    expect(result.current.coherenceScrollTarget).toEqual({
      roomId: ROOM,
      eventId: EVENT,
    });
  });

  it.each([
    ['no options', undefined],
    ['a null event id', null],
    ['an empty event id', ''],
    ['a blank event id', '   '],
  ])('has no target when the room is opened with %s', (_case, eventId) => {
    const { result, openChat } = mountPanel();
    openChat(ROOM, eventId);
    expect(result.current.coherenceRoomId).toBe(ROOM);
    expect(result.current.coherenceScrollTarget).toBeNull();
  });

  it.each([
    ['null', null],
    ['empty', ''],
    ['blank', '   '],
  ])('has no target when the room id is %s', (_case, roomId) => {
    const { result, openChat } = mountPanel();
    openChat(roomId, EVENT);
    expect(result.current.coherenceRoomId).toBeNull();
    expect(result.current.coherenceScrollTarget).toBeNull();
  });

  it('clears the target once the panel consumes it, and leaves the room open', () => {
    const { result, openChat } = mountPanel();
    openChat(ROOM, EVENT);
    act(() => {
      result.current.consumeCoherenceScrollTarget();
    });
    expect(result.current.coherenceScrollTarget).toBeNull();
    expect(result.current.coherenceRoomId).toBe(ROOM);
    expect(result.current.mode).toBe('coherence');
  });

  it('clears the target when the chat is closed', () => {
    const { result, openChat } = mountPanel();
    openChat(ROOM, EVENT);
    act(() => {
      result.current.closeCoherenceChat();
    });
    expect(result.current.coherenceScrollTarget).toBeNull();
    expect(result.current.coherenceRoomId).toBeNull();
    expect(result.current.mode).toBe('space');
  });

  it('replaces the target on a second open', () => {
    const { result, openChat } = mountPanel();
    openChat(ROOM, EVENT);
    openChat(OTHER_ROOM, '$second-event', 'other-slug');
    expect(result.current.coherenceScrollTarget).toEqual({
      roomId: OTHER_ROOM,
      eventId: '$second-event',
    });
  });

  it('replaces the target when another message of the same room is opened', () => {
    const { result, openChat } = mountPanel();
    openChat(ROOM, EVENT);
    openChat(ROOM, '$second-event');
    expect(result.current.coherenceScrollTarget).toEqual({
      roomId: ROOM,
      eventId: '$second-event',
    });
  });

  it('drops the target when the next open names no message', () => {
    const { result, openChat } = mountPanel();
    openChat(ROOM, EVENT);
    openChat(OTHER_ROOM, undefined, 'other-slug');
    expect(result.current.coherenceRoomId).toBe(OTHER_ROOM);
    expect(result.current.coherenceScrollTarget).toBeNull();
  });

  it('sets a target again after one was consumed', () => {
    const { result, openChat } = mountPanel();
    openChat(ROOM, EVENT);
    act(() => {
      result.current.consumeCoherenceScrollTarget();
    });
    openChat(ROOM, EVENT);
    expect(result.current.coherenceScrollTarget).toEqual({
      roomId: ROOM,
      eventId: EVENT,
    });
  });
});
