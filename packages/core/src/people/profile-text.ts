/** Text that carries an identifier instead of a name: an email, a wallet, an account or chat id. */
const ID_PATTERNS = [
  /[^\s@]+@[^\s@]+\.[^\s@]+/,
  /0x[0-9a-f]{40}/i,
  /did:[a-z0-9]+:/i,
  /@[^\s:@]+:[^\s]+/,
];
export const looksLikeAnId = (text: string) =>
  ID_PATTERNS.some((pattern) => pattern.test(text));

export const cleanProfileText = (
  value: string | null | undefined,
): string | null => {
  const text = value?.trim();
  return text && !looksLikeAnId(text) ? text : null;
};
