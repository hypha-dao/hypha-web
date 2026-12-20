import { describe, expect, it } from 'vitest';
import { coherencePageOffset } from '../queries';

describe('coherencePageOffset', () => {
  it('starts at zero when no offset is given', () => {
    expect(coherencePageOffset(undefined)).toBe(0);
    expect(coherencePageOffset(0)).toBe(0);
  });

  it('keeps a finite page offset', () => {
    expect(coherencePageOffset(24)).toBe(24);
  });

  it('does not turn an overflowed offset into the first page', () => {
    expect(coherencePageOffset(Number.POSITIVE_INFINITY)).toBe('overflow');
    expect(coherencePageOffset((1e308 - 1) * 100)).toBe('overflow');
    expect(coherencePageOffset(1e20)).toBe('overflow');
    expect(coherencePageOffset(Number.MAX_SAFE_INTEGER + 1)).toBe('overflow');
  });
});
