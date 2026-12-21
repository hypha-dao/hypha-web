const MAX_BASE_LENGTH = 24;
const NUMBERED_ATTEMPTS = 9;

/** How a code is compared: links get retyped, so case and spaces around it do not count. */
export const normaliseReferralCode = (ref: string) => ref.trim().toLowerCase();

/** The code a nickname asks for, before uniqueness. `Zoë K.` gives `zoe-k`. */
export function referralCodeBase(nickname: string | null | undefined): string {
  const base = (nickname ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, MAX_BASE_LENGTH)
    .replace(/^-+|-+$/g, '');
  return base || 'guest';
}

/**
 * Codes to try in order: the nickname, then numbered (`ada-2`), then with a random ending, so
 * a popular nickname never runs out.
 */
export function* referralCodeCandidates(
  nickname: string | null | undefined,
  randomSuffix: () => string,
): Generator<string> {
  const base = referralCodeBase(nickname);
  yield base;
  for (let n = 2; n <= NUMBERED_ATTEMPTS; n += 1) yield `${base}-${n}`;
  for (let n = 0; n < 3; n += 1) yield `${base}-${randomSuffix()}`;
}
