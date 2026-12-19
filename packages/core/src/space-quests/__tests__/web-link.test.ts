import { describe, expect, it } from 'vitest';
import { QUEST_WEB_LINK_MAX, blankToNull, isSafeWebLink } from '../web-link';

describe('quest deliverable web links', () => {
  it('treats blank and whitespace as null', () => {
    expect(blankToNull('')).toBeNull();
    expect(blankToNull('   ')).toBeNull();
    expect(blankToNull('https://example.org/map')).toBe(
      'https://example.org/map',
    );
  });

  it('accepts a complete http(s) link', () => {
    expect(isSafeWebLink('https://example.org/map')).toBe(true);
    expect(isSafeWebLink('http://example.org/a')).toBe(true);
  });

  it('refuses a scheme with no hostname', () => {
    expect(isSafeWebLink('https://')).toBe(false);
    expect(isSafeWebLink('http://')).toBe(false);
  });

  it('refuses links longer than the read cap', () => {
    expect(
      isSafeWebLink(`https://example.org/${'a'.repeat(QUEST_WEB_LINK_MAX)}`),
    ).toBe(false);
  });
});
