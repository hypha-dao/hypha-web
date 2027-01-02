import { unstable_serialize } from 'swr';
import { describe, expect, it } from 'vitest';

import {
  ALL_SPACES_ENDPOINT,
  allSpacesKey,
  spaceBySlugKey,
  spaceEnergyEndpoint,
  spaceEnergyKey,
  spaceMembersPageUrl,
  spaceOrganisationKey,
  spacesListKey,
} from '../swr-keys';

/** SWR shares an entry between two keys only when they serialize alike. */
const entry = (key: unknown) => unstable_serialize(key as never);

describe('shared SWR keys', () => {
  it('gives every reader of the list of all spaces one entry', () => {
    expect(ALL_SPACES_ENDPOINT).toBe('/api/v1/spaces?parentOnly=false');
    expect(allSpacesKey()).toEqual(['/api/v1/spaces?parentOnly=false']);
    // A new array each call, the same entry each time.
    expect(entry(allSpacesKey())).toBe(entry(allSpacesKey()));
    // `useDbSpaces({ parentOnly: false })` builds its endpoint from a URL.
    const url = new URL('/api/v1/spaces', 'https://hypha.test');
    url.searchParams.set('parentOnly', 'false');
    expect(entry(spacesListKey(url.pathname + url.search))).toBe(
      entry(allSpacesKey()),
    );
  });

  it('keeps the shapes that used to split the list apart from the shared one', () => {
    // The three shapes one URL was cached under. Only the first is in use.
    const shared = entry(allSpacesKey());
    expect(entry([ALL_SPACES_ENDPOINT])).toBe(shared);
    expect(entry(ALL_SPACES_ENDPOINT)).not.toBe(shared);
    expect(entry([ALL_SPACES_ENDPOINT, 'token-sentinel'])).not.toBe(shared);
  });

  it('keeps other lists of spaces apart from the list of all spaces', () => {
    expect(entry(spacesListKey('/api/v1/spaces?parentOnly=true'))).not.toBe(
      entry(allSpacesKey()),
    );
    expect(
      entry(spacesListKey('/api/v1/spaces?web3SpaceIds=1&parentOnly=false')),
    ).not.toBe(entry(allSpacesKey()));
  });

  it('keys a space and its organisation by their URL, with no token', () => {
    expect(spaceBySlugKey('garden')).toBe('/api/v1/spaces/garden');
    expect(spaceOrganisationKey('garden')).toBe(
      '/api/v1/spaces/garden/organisation',
    );
    expect(entry(spaceOrganisationKey('garden'))).not.toBe(
      entry(spaceBySlugKey('garden')),
    );
    expect(entry(spaceOrganisationKey('garden'))).not.toBe(
      entry(spaceOrganisationKey('orchard')),
    );
  });

  it('keys the energy data of a space the way its hook and its warm-up do', () => {
    expect(spaceEnergyEndpoint('garden')).toBe('/api/v1/spaces/garden/energy');
    expect(spaceEnergyKey('garden')).toEqual(['/api/v1/spaces/garden/energy']);
    expect(entry(spaceEnergyKey('garden'))).toBe(
      entry([spaceEnergyEndpoint('garden')]),
    );
    expect(spaceEnergyEndpoint('a b')).toBe('/api/v1/spaces/a%20b/energy');
  });

  it('writes a roster page the way each of its readers writes it', () => {
    const page = spaceMembersPageUrl('garden', 1, 100);
    expect(page).toBe('/api/v1/spaces/garden/members?page=1&pageSize=100');
    // The members hook (`query-string`, keys sorted) and the quest pickers
    // (`URLSearchParams`) write the same URL, so the request can be shared.
    const params = new URLSearchParams({ page: '1', pageSize: '100' });
    expect(`/api/v1/spaces/garden/members?${params}`).toBe(page);
    expect(spaceMembersPageUrl('garden', 2, 100)).not.toBe(page);
  });
});
