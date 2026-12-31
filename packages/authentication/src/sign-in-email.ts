/** The part of a Privy linked account this module reads; the server and browser SDKs share it. */
export type SignInAccount = {
  type: string;
  address?: unknown;
  email?: unknown;
};

/**
 * The sign-in options whose email counts as the person's own, in order of preference.
 *
 * Privy passes on the email of other options too (Discord, GitHub, Spotify, LINE, custom
 * providers), but not whether the person confirmed it there, so those are left out. An account
 * gets a stored profile by its email: add an option only if its provider vouches for the email.
 */
const EMAIL_SOURCES = [
  { type: 'email', field: 'address' },
  { type: 'google_oauth', field: 'email' },
  { type: 'apple_oauth', field: 'email' },
  { type: 'linkedin_oauth', field: 'email' },
] as const;

/** The email of a Privy account, as Privy has it, or undefined when no option gives one. */
export function findSignInEmail(
  accounts: readonly SignInAccount[],
): string | undefined {
  for (const { type, field } of EMAIL_SOURCES) {
    const value = accounts.find((account) => account.type === type)?.[field];
    if (typeof value === 'string' && value.includes('@')) return value;
  }
  return undefined;
}
