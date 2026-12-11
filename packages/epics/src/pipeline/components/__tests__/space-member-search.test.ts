import { describe, expect, it } from 'vitest';
import {
  memberMatchesSearch,
  normalizeMemberSearch,
} from '../space-member-select';

describe('memberMatchesSearch', () => {
  it('matches every token against name, nickname, or email text', () => {
    const haystack = 'Marcus Saul marcus marcus@example.com';
    expect(memberMatchesSearch(haystack, 'marc')).toBe(true);
    expect(memberMatchesSearch(haystack, 'marcus saul')).toBe(true);
    expect(memberMatchesSearch(haystack, 'saul marc')).toBe(true);
    expect(memberMatchesSearch(haystack, 'zoe')).toBe(false);
  });

  it('ignores accents when comparing', () => {
    expect(normalizeMemberSearch('José')).toBe('jose');
    expect(memberMatchesSearch('José García', 'jose garcia')).toBe(true);
    expect(memberMatchesSearch('Jose Garcia', 'josé')).toBe(true);
  });

  it('treats blank search as a match', () => {
    expect(memberMatchesSearch('Anyone', '   ')).toBe(true);
  });
});
