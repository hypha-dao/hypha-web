import { describe, expect, it } from 'vitest';

import { stripDescription } from '../stripDescription';
import { unescapeMarkdownPunctuation } from '../unescape-markdown-punctuation';

describe('unescapeMarkdownPunctuation', () => {
  it('removes the backslash before CommonMark punctuation', () => {
    expect(unescapeMarkdownPunctuation('@\\~Bart')).toBe('@~Bart');
    expect(unescapeMarkdownPunctuation('a\\_b\\*c\\[d')).toBe('a_b*c[d');
  });
});

describe('stripDescription', () => {
  it('unescapes TipTap punctuation then decodes HTML entities', () => {
    expect(stripDescription('@\\~Bart &#x26; friends')).toBe(
      '@~Bart & friends',
    );
  });
});
