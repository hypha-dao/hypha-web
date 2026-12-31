import { describe, expect, it } from 'vitest';
import {
  dealNoteUrlTransform,
  escapeHtmlOutsideCode,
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

describe('escapeHtmlOutsideCode', () => {
  it('turns an escaped brace or bracket into the entity alone', () => {
    // A backslash left in front would show the entity as typed text.
    expect(escapeHtmlOutsideCode('\\{name\\}')).toBe('&#123;name&#125;');
    expect(escapeHtmlOutsideCode('\\<div>')).toBe('&lt;div>');
    expect(escapeHtmlOutsideCode('a \\< b and 1 < 2')).toBe(
      'a &lt; b and 1 &lt; 2',
    );
  });

  it('keeps an escaped backslash and still escapes what follows it', () => {
    expect(escapeHtmlOutsideCode('\\\\{name}')).toBe('\\\\&#123;name&#125;');
    expect(escapeHtmlOutsideCode('C:\\new {x}')).toBe('C:\\new &#123;x&#125;');
  });

  it('does not open a code span at an escaped backtick', () => {
    expect(escapeHtmlOutsideCode('x \\` y < z')).toBe('x \\` y &lt; z');
  });

  it('leaves a code span alone up to the run of backticks that closes it', () => {
    expect(escapeHtmlOutsideCode('`a < b` {x}')).toBe('`a < b` &#123;x&#125;');
    expect(escapeHtmlOutsideCode('``a < ` b {x}`` <c>')).toBe(
      '``a < ` b {x}`` &lt;c>',
    );
    expect(escapeHtmlOutsideCode('`a \\` <b>')).toBe('`a \\` &lt;b>');
  });

  it('leaves fenced and indented code alone', () => {
    const source = ['```', 'if (a < b) { x }', '```', '    <pre> {y}'].join(
      '\n',
    );
    expect(escapeHtmlOutsideCode(source)).toBe(source);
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
