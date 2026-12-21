/** The limit of the profile forms. */
export const NICKNAME_MAX_LENGTH = 12;

const NUMBERED_ATTEMPTS = 9;
const RANDOM_ATTEMPTS = 5;

/** Latin letters that Unicode does not split into a letter and a mark. */
const PLAIN_LETTERS: Record<string, string> = {
  ø: 'o',
  æ: 'ae',
  œ: 'oe',
  ß: 'ss',
  ł: 'l',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ı: 'i',
};

const cut = (value: string, length: number) =>
  value.slice(0, length).replace(/-+$/, '');

/** The profile's address, from its nickname. */
export const slugFromNickname = (nickname: string) =>
  nickname.toLowerCase().replace(/\s+/g, '-');

/**
 * The nickname a first name asks for: plain letters and digits, since it is also the profile's
 * address. `Zoë` gives `Zoe`. A name without any Latin letter gives `member`.
 */
export function nicknameBase(firstName: string): string {
  const plain = firstName
    .replace(/[øæœßłđðþı]/giu, (letter) => {
      const lower = letter.toLowerCase();
      const found = PLAIN_LETTERS[lower] ?? '';
      return letter === lower
        ? found
        : found.charAt(0).toUpperCase() + found.slice(1);
    })
    .normalize('NFKD')
    .replace(/[\p{M}'’]/gu, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+/, '');
  return cut(plain, NICKNAME_MAX_LENGTH) || 'member';
}

/**
 * Nicknames to try in order: the name, then numbered (`Ada2`), then with a random ending, so a
 * common name never runs out.
 */
export function nicknameCandidates(
  firstName: string,
  randomSuffix: () => string,
): string[] {
  const base = nicknameBase(firstName);
  const withEnding = (ending: string) =>
    cut(base, NICKNAME_MAX_LENGTH - ending.length) + ending;
  return [
    base,
    ...Array.from({ length: NUMBERED_ATTEMPTS - 1 }, (_, n) =>
      withEnding(String(n + 2)),
    ),
    ...Array.from({ length: RANDOM_ATTEMPTS }, () =>
      withEnding(randomSuffix()),
    ),
  ];
}
