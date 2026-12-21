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
});
