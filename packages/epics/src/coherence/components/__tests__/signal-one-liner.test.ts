import { describe, expect, it } from 'vitest';
import { signalOneLiner } from '../signal-feed-row';

describe('signalOneLiner', () => {
  it('keeps the words and drops bold markers and link syntax', () => {
    expect(
      signalOneLiner(
        'Ask **neighbours** to read [the brief](https://example.test/brief).',
      ),
    ).toBe('Ask neighbours to read the brief.');
  });

  it('returns an empty excerpt when the description is missing', () => {
    expect(signalOneLiner(null)).toBe('');
    expect(signalOneLiner(undefined)).toBe('');
  });

  it('keeps fenced-block text and drops HTML tags', () => {
    expect(signalOneLiner('```\nMeet by the river.\n```')).toBe(
      'Meet by the river.',
    );
    expect(signalOneLiner('<p>Keep the orchard path open.</p>')).toBe(
      'Keep the orchard path open.',
    );
  });

  it('unescapes TipTap markdown so mention labels keep @ without a backslash', () => {
    expect(
      signalOneLiner(
        'Ping \\[@Bart Elbertse](/profile/bart-elbertse) about the orchard.',
      ),
    ).toBe('Ping @Bart Elbertse about the orchard.');
    expect(signalOneLiner('[@Ada Lovelace](/profile/ada) left a note.')).toBe(
      '@Ada Lovelace left a note.',
    );
  });
});
