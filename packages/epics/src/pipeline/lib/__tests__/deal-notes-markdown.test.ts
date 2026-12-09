import { describe, expect, it } from 'vitest';
import {
  dealNoteUrlTransform,
  prepareDealNotesMarkdown,
} from '../deal-notes-markdown';

describe('prepareDealNotesMarkdown', () => {
  it('keeps markdown links and emphasis while escaping JSX and MDX', () => {
    expect(
      prepareDealNotesMarkdown(
        'See [the brief](https://example.com/brief) and **note** {(x)} <script>',
      ),
    ).toBe(
      'See [the brief](https://example.com/brief) and **note** &#123;(x)&#125; &lt;script>',
    );
  });
});

describe('dealNoteUrlTransform', () => {
  it('allows http(s) and drops other protocols', () => {
    expect(dealNoteUrlTransform('https://example.com/a')).toBe(
      'https://example.com/a',
    );
    expect(dealNoteUrlTransform('http://example.com/a')).toBe(
      'http://example.com/a',
    );
    expect(dealNoteUrlTransform('javascript:alert(1)')).toBe('');
    expect(dealNoteUrlTransform('mailto:a@example.com')).toBe('');
  });
});
