/**
 * Segments a person slug never takes: the static routes beside
 * `people/[personSlug]` (the signed-in profile, the lookups, the profile
 * forms). A host's allowlist refuses them as a person slug, so a rule for
 * `people/:personSlug/...` never reaches a sibling route. Pure.
 */
export const RESERVED_PERSON_SLUGS: readonly string[] = [
  'me',
  'by-web3-address',
  'by-web3-addresses',
  'create-profile',
  'edit-profile',
  'search',
];
