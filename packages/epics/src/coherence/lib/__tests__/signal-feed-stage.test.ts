import { describe, expect, it } from 'vitest';
import { parseSignalFeedStage, signalFeedStage } from '../signal-feed-stage';

const done = new Set(['done']);

describe('signalFeedStage', () => {
  it('keeps a quiet signal open', () => {
    expect(
      signalFeedStage(
        { archived: false, messages: 0, progressStatus: 'backlog' },
        done,
      ),
    ).toBe('open');
  });

  it('treats a comment as in discussion', () => {
    expect(
      signalFeedStage(
        { archived: false, messages: 2, progressStatus: 'todo' },
        done,
      ),
    ).toBe('discussion');
  });

  it('treats a finished status as converted, ahead of comments', () => {
    expect(
      signalFeedStage(
        { archived: false, messages: 4, progressStatus: 'done' },
        done,
      ),
    ).toBe('converted');
  });

  it('treats archived as archived, ahead of a finished status', () => {
    expect(
      signalFeedStage(
        { archived: true, messages: 3, progressStatus: 'done' },
        done,
      ),
    ).toBe('archived');
  });
});

describe('parseSignalFeedStage', () => {
  it('accepts the four stages and rejects anything else', () => {
    expect(parseSignalFeedStage('open')).toBe('open');
    expect(parseSignalFeedStage('discussion')).toBe('discussion');
    expect(parseSignalFeedStage('converted')).toBe('converted');
    expect(parseSignalFeedStage('archived')).toBe('archived');
    expect(parseSignalFeedStage('new')).toBeNull();
    expect(parseSignalFeedStage(null)).toBeNull();
  });
});
