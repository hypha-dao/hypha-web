import { describe, expect, it } from 'vitest';
import { parseSignalFeedStage, signalFeedStage } from '../signal-feed-stage';

describe('signalFeedStage', () => {
  it('keeps a quiet signal live', () => {
    expect(signalFeedStage({ archived: false, messages: 0 })).toBe('live');
  });

  it('keeps a commented signal live with the quiet ones', () => {
    expect(signalFeedStage({ archived: false, messages: 2 })).toBe('live');
  });

  it('treats archived as archived, ahead of comments', () => {
    expect(signalFeedStage({ archived: true, messages: 3 })).toBe('archived');
  });
});

describe('parseSignalFeedStage', () => {
  it('accepts Live and Archived and maps the old Open / In discussion tabs onto Live', () => {
    expect(parseSignalFeedStage('live')).toBe('live');
    expect(parseSignalFeedStage('archived')).toBe('archived');
    expect(parseSignalFeedStage('open')).toBe('live');
    expect(parseSignalFeedStage('discussion')).toBe('live');
    expect(parseSignalFeedStage('converted')).toBeNull();
    expect(parseSignalFeedStage('new')).toBeNull();
    expect(parseSignalFeedStage(null)).toBeNull();
  });
});
