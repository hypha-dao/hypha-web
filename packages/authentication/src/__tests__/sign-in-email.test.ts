import { describe, expect, it } from 'vitest';
import { findSignInEmail } from '../sign-in-email';

const EMAIL = { type: 'email', address: 'email@example.test' };
const GOOGLE = { type: 'google_oauth', email: 'google@example.test' };
const APPLE = { type: 'apple_oauth', email: 'apple@example.test' };
const LINKEDIN = { type: 'linkedin_oauth', email: 'linkedin@example.test' };
const WALLET = { type: 'wallet', address: '0x1' };

describe('findSignInEmail', () => {
  it.each([
    [EMAIL, 'email@example.test'],
    [GOOGLE, 'google@example.test'],
    [APPLE, 'apple@example.test'],
    [LINKEDIN, 'linkedin@example.test'],
  ])('reads the email of $type next to a wallet', (account, email) => {
    expect(findSignInEmail([WALLET, account])).toBe(email);
  });

  it('prefers email, then Google, Apple and LinkedIn, in any order given', () => {
    expect(findSignInEmail([LINKEDIN, APPLE, GOOGLE, EMAIL])).toBe(
      EMAIL.address,
    );
    expect(findSignInEmail([LINKEDIN, APPLE, GOOGLE])).toBe(GOOGLE.email);
    expect(findSignInEmail([LINKEDIN, APPLE])).toBe(APPLE.email);
  });

  it('goes on to the next option when one has no email', () => {
    expect(
      findSignInEmail([
        { type: 'google_oauth', email: '' },
        { type: 'apple_oauth', email: null },
        LINKEDIN,
      ]),
    ).toBe(LINKEDIN.email);
  });

  it.each([
    'discord_oauth',
    'github_oauth',
    'spotify_oauth',
    'line_oauth',
    'custom:example',
  ])('does not take the email of %s, which may be unconfirmed', (type) => {
    expect(
      findSignInEmail([{ type, email: 'other@example.test' }]),
    ).toBeUndefined();
  });

  it('finds none on a wallet-only or empty account', () => {
    expect(findSignInEmail([WALLET])).toBeUndefined();
    expect(findSignInEmail([])).toBeUndefined();
  });
});
