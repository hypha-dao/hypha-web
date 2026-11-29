import { describe, expect, it } from 'vitest';
import {
  leadSignalFeedStage,
  parseSignalFeedStage,
  signalFeedStage,
} from '../signal-feed-stage';

describe('signalFeedStage', () => {
  it('keeps a quiet signal open', () => {
    expect(signalFeedStage({ archived: false, messages: 0 })).toBe('open');
  });

  it('treats a comment as in discussion', () => {
    expect(signalFeedStage({ archived: false, messages: 2 })).toBe(
      'discussion',
    );
  });

  it('treats archived as archived, ahead of comments', () => {
    expect(signalFeedStage({ archived: true, messages: 3 })).toBe('archived');
  });
});

describe('leadSignalFeedStage', () => {
  it('opens In Discussion when Open is empty', () => {
    expect(leadSignalFeedStage('open', 0)).toBe('discussion');
  });

  it('stays on Open when it has signals, and leaves other stages alone', () => {
    expect(leadSignalFeedStage('open', 2)).toBe('open');
    expect(leadSignalFeedStage('archived', 0)).toBe('archived');
  });
});

describe('parseSignalFeedStage', () => {
  it('accepts the three stages and rejects anything else', () => {
    expect(parseSignalFeedStage('open')).toBe('open');
    expect(parseSignalFeedStage('discussion')).toBe('discussion');
    expect(parseSignalFeedStage('archived')).toBe('archived');
    expect(parseSignalFeedStage('converted')).toBeNull();
    expect(parseSignalFeedStage('new')).toBeNull();
    expect(parseSignalFeedStage(null)).toBeNull();
  });
});
