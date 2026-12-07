/**
 * Compass URLs of the white-label tree. Pure, so they can be tested without
 * the pages.
 */

/**
 * Where Submit for voting goes: the ratify overlay over Compass, with the
 * chosen sections preselected (none: the form preselects every proposable
 * one). `sectionHref` is the white-label section URL builder.
 */
export function compassProposeHref(
  sectionHref: (section: string, search?: string) => string,
  sectionKeys: readonly string[] = [],
): string {
  if (sectionKeys.length === 0) return sectionHref('compass/create');
  const query = new URLSearchParams({ sections: sectionKeys.join(',') });
  return sectionHref('compass/create', `?${query.toString()}`);
}

/**
 * Where the ratify form returns: Compass, for success, back and close. After
 * submit the sections show "on voting" there, each with a link to its
 * proposal (the link guard keeps it in the tree when Agreements is shown).
 */
export function compassRatifyHrefs(sectionHref: (section: string) => string): {
  successfulUrl: string;
  backUrl: string;
  closeUrl: string;
} {
  const compass = sectionHref('compass');
  return { successfulUrl: compass, backUrl: compass, closeUrl: compass };
}
