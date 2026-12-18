import { describe, expect, it } from 'vitest';
import {
  isMessageGroupContinuation,
  messageGroupContinuations,
  type MessageGroupCandidate,
} from '../message-group';

const SEVEN_MINUTES_MS = 7 * 60 * 1000;

function message(
  overrides: Partial<MessageGroupCandidate> & { timestamp: Date },
): MessageGroupCandidate {
  return {
    role: 'member',
    senderMatrixId: '@ada:hypha',
    ...overrides,
  };
}

describe('isMessageGroupContinuation', () => {
  const start = new Date(2026, 5, 15, 11, 32, 0, 0);

  it('groups successive messages from the same author inside seven minutes', () => {
    const first = message({ timestamp: start });
    const second = message({
      timestamp: new Date(start.getTime() + 60_000),
    });
    expect(isMessageGroupContinuation(first, second)).toBe(true);
  });

  it('still groups a message sent at exactly seven minutes', () => {
    const first = message({ timestamp: start });
    const second = message({
      timestamp: new Date(start.getTime() + SEVEN_MINUTES_MS),
    });
    expect(isMessageGroupContinuation(first, second)).toBe(true);
  });

  it('starts a new block after seven minutes', () => {
    const first = message({ timestamp: start });
    const second = message({
      timestamp: new Date(start.getTime() + SEVEN_MINUTES_MS + 1),
    });
    expect(isMessageGroupContinuation(first, second)).toBe(false);
  });

  it('starts a new block when the author changes', () => {
    const first = message({ timestamp: start });
    const second = message({
      timestamp: new Date(start.getTime() + 1_000),
      senderMatrixId: '@grace:hypha',
    });
    expect(isMessageGroupContinuation(first, second)).toBe(false);
  });

  it('keeps two agents apart when they share a bot account', () => {
    const first = message({
      timestamp: start,
      senderMatrixId: '@agents:hypha',
      agentSpecialistId: 'researcher',
    });
    const second = message({
      timestamp: new Date(start.getTime() + 1_000),
      senderMatrixId: '@agents:hypha',
      agentSpecialistId: 'facilitator',
    });
    expect(isMessageGroupContinuation(first, second)).toBe(false);
  });

  it('groups the same specialist', () => {
    const first = message({
      timestamp: start,
      senderMatrixId: '@agents:hypha',
      agentSpecialistId: 'researcher',
    });
    const second = message({
      timestamp: new Date(start.getTime() + 1_000),
      senderMatrixId: '@agents:hypha',
      agentSpecialistId: 'researcher',
    });
    expect(isMessageGroupContinuation(first, second)).toBe(true);
  });

  it('opens a new block for a reply so the quote keeps an avatar', () => {
    const first = message({ timestamp: start });
    const reply = message({
      timestamp: new Date(start.getTime() + 1_000),
      replyTo: { eventId: '$original', authorLabel: 'Grace' },
    });
    const followUp = message({
      timestamp: new Date(start.getTime() + 2_000),
    });
    expect(isMessageGroupContinuation(first, reply)).toBe(false);
    expect(isMessageGroupContinuation(reply, followUp)).toBe(true);
  });

  it('does not group synthetic rows', () => {
    const first = message({ timestamp: start });
    const pending = message({
      timestamp: new Date(start.getTime() + 1_000),
      isSynthetic: true,
    });
    expect(isMessageGroupContinuation(first, pending)).toBe(false);
    expect(isMessageGroupContinuation(pending, first)).toBe(false);
  });

  it('does not group across a missing timestamp or backwards clock', () => {
    const first = message({ timestamp: start });
    expect(
      isMessageGroupContinuation(first, {
        role: 'member',
        senderMatrixId: '@ada:hypha',
      }),
    ).toBe(false);
    expect(
      isMessageGroupContinuation(
        message({ timestamp: new Date(start.getTime() + 1_000) }),
        first,
      ),
    ).toBe(false);
  });

  it('does not group across local midnight', () => {
    const late = message({ timestamp: new Date(2026, 5, 15, 23, 58, 0, 0) });
    const early = message({ timestamp: new Date(2026, 5, 16, 0, 1, 0, 0) });
    expect(isMessageGroupContinuation(late, early)).toBe(false);
  });

  it('groups your own messages when the matrix id is still unknown', () => {
    const first = message({
      timestamp: start,
      role: 'user',
      senderMatrixId: undefined,
    });
    const second = message({
      timestamp: new Date(start.getTime() + 1_000),
      role: 'user',
      senderMatrixId: undefined,
    });
    expect(isMessageGroupContinuation(first, second)).toBe(true);
  });

  it('does not group when a divider sits between the messages', () => {
    const first = message({ timestamp: start });
    const second = message({
      timestamp: new Date(start.getTime() + 1_000),
    });
    expect(isMessageGroupContinuation(first, second, { separated: true })).toBe(
      false,
    );
  });
});

describe('messageGroupContinuations', () => {
  const start = new Date(2026, 5, 15, 11, 32, 0, 0);

  it('breaks the block on a date or unread divider, then starts again', () => {
    const ada = (offset: number): MessageGroupCandidate =>
      message({ timestamp: new Date(start.getTime() + offset) });
    const flags = messageGroupContinuations([
      { kind: 'break' },
      { kind: 'message', message: ada(0) },
      { kind: 'message', message: ada(1_000) },
      { kind: 'break' },
      { kind: 'message', message: ada(2_000) },
      { kind: 'message', message: ada(3_000) },
    ]);
    expect(flags).toEqual([false, false, true, false, false, true]);
  });
});
