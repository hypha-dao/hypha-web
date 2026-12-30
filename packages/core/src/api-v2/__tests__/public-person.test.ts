import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const HYPHA = vi.hoisted(() => 'hypha-channel');
vi.mock('@hypha-platform/storage-postgres', () => ({
  HYPHA_CHANNEL_ID: HYPHA,
}));
const connectionFor = vi.hoisted(() => vi.fn(() => 'db'));
vi.mock('../../data-access/connection', () => ({ connectionFor }));
const findPublicProfilesBySubs = vi.hoisted(() => vi.fn());
vi.mock('../../people/server/queries', () => ({ findPublicProfilesBySubs }));

import { findAuthorProfiles } from '../../data-access/people';
import {
  PUBLIC_PERSON_FIELDS,
  toPublicAuthor,
  toPublicPerson,
} from '../public-profile';

const row = (over: Record<string, unknown> = {}) => ({
  sub: 'did:test:ada',
  slug: 'ada',
  name: 'Ada',
  surname: 'Lovelace',
  nickname: 'Countess',
  avatarUrl: 'https://img.example/a.png',
  ...over,
});

describe('one person in every v2 answer (#2787)', () => {
  it('carries exactly the public fields, whatever the row holds', () => {
    const person = toPublicPerson({
      ...row(),
      id: 7,
      email: 'a@example.org',
      address: '0x1',
      preferredCurrency: 'EUR',
    } as never);
    expect(Object.keys(person!).sort()).toEqual(
      [...PUBLIC_PERSON_FIELDS].sort(),
    );
  });

  it.each([
    ['name and surname', {}, 'Ada Lovelace'],
    ['only the name', { surname: null }, 'Ada'],
    ['only the surname', { name: ' ' }, 'Lovelace'],
    ['the nickname', { name: null, surname: '' }, 'Countess'],
    ['the handle', { name: null, surname: null, nickname: '' }, 'ada'],
    [
      'nothing at all',
      { name: null, surname: null, nickname: null, slug: null },
      null,
    ],
  ])('displayName: %s', (_case, over, expected) => {
    expect(toPublicPerson(row(over))).toMatchObject({ displayName: expected });
  });

  it('an empty field is null, not an empty string', () => {
    expect(toPublicPerson(row({ avatarUrl: '', nickname: '' }))).toMatchObject({
      avatarUrl: null,
      nickname: null,
    });
  });

  it('a text field that holds an email, a wallet or an account id is null', () => {
    const wallet = `0x${'a1'.repeat(20)}`;
    expect(
      toPublicPerson(
        row({
          name: 'ada@example.org',
          surname: wallet,
          nickname: 'did:privy:abc',
          slug: wallet,
        }),
      ),
    ).toMatchObject({
      displayName: null,
      name: null,
      surname: null,
      nickname: null,
      slug: null,
    });
    expect(
      toPublicPerson(row({ name: null, surname: null, nickname: 'a@b.org' })),
    ).toMatchObject({ displayName: 'ada', nickname: null });
  });

  it('no profile, no subject or a Space acting as a person: nobody', () => {
    for (const nobody of [
      null,
      undefined,
      row({ sub: null }),
      row({ sub: 'space:5' }),
    ]) {
      expect(toPublicPerson(nobody)).toBeNull();
      expect(toPublicAuthor({ type: 'person' }, nobody)).toBeNull();
    }
  });
});

describe('the profiles of authors', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('on the Hypha channel the rows are used as they are: no query', async () => {
    const found = await findAuthorProfiles({ channelId: HYPHA }, [row(), null]);
    expect(found.get('did:test:ada')).toEqual(row());
    expect(connectionFor).not.toHaveBeenCalled();
    expect(findPublicProfilesBySubs).not.toHaveBeenCalled();
  });

  it('on another channel only the subjects are used, in one read of the platform', async () => {
    findPublicProfilesBySubs.mockResolvedValue([row()]);
    const found = await findAuthorProfiles({ channelId: 'second' }, [
      row({ name: 'Stale copy' }),
      row({ sub: 'did:test:unknown' }),
      null,
    ]);
    expect([...found]).toEqual([['did:test:ada', row()]]);
    expect(findPublicProfilesBySubs).toHaveBeenCalledOnce();
    expect(findPublicProfilesBySubs.mock.calls[0]![0]).toEqual({
      subs: ['did:test:ada', 'did:test:unknown'],
    });
    // The platform's database: a service, with no channel.
    expect(connectionFor.mock.calls).toEqual([
      [{ actor: { kind: 'service', name: 'public-profiles' } }],
    ]);
  });
});

describe('no v2 route builds its own person', () => {
  const SRC = path.resolve(__dirname, '../..');
  const APP = path.resolve(SRC, '../../../apps/web/src');
  const BUILDER = path.join(SRC, 'api-v2/public-profile.ts');
  /** Fields only a person has: a file that names one reads or builds a person itself. */
  const PERSON_FIELD = /\b(surname|nickname)\b/;

  const codeOf = (text: string) =>
    text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const at = path.join(dir, entry.name);
      if (entry.isDirectory())
        return entry.name === '__tests__' ? [] : files(at);
      return /\.tsx?$/.test(entry.name) ? [at] : [];
    });
  const isFile = (at: string) =>
    statSync(at, { throwIfNoEntry: false })?.isFile() === true;

  /** The routes, their builders, and every feature these reach. */
  function scanned(): string[] {
    const queue = [
      ...files(path.join(SRC, 'api-v2')),
      ...files(path.join(APP, 'app/api/v2')),
      ...files(path.join(APP, 'lib/api-v2')),
    ];
    const seen = new Set(queue);
    for (const file of queue) {
      const code = codeOf(readFileSync(file, 'utf8'));
      for (const [, from] of code.matchAll(/from\s+'(\.[^']+)'/g)) {
        const base = path.resolve(path.dirname(file), from!);
        const target = [`${base}.ts`, path.join(base, 'index.ts')].find(isFile);
        if (!target || seen.has(target)) continue;
        if (!target.startsWith(path.join(SRC, 'features') + path.sep)) continue;
        seen.add(target);
        queue.push(target);
      }
    }
    return queue;
  }

  it('only `toPublicPerson` names the fields of a person', () => {
    const all = scanned();
    for (const feature of ['list-proposals', 'get-me'])
      expect(all).toContain(path.join(SRC, 'features', feature, 'index.ts'));
    expect(all).toContain(path.join(APP, 'app/api/v2/people/me/route.ts'));
    const offenders = all.filter(
      (file) =>
        file !== BUILDER &&
        PERSON_FIELD.test(codeOf(readFileSync(file, 'utf8'))),
    );
    expect(
      offenders,
      'Build a person with toPublicPerson (api-v2/public-profile.ts).',
    ).toEqual([]);
  });

  it('catches a route that builds one', () => {
    const own = 'const creator = { name: row.name, surname: row.surname };';
    expect(PERSON_FIELD.test(codeOf(own))).toBe(true);
    expect(PERSON_FIELD.test(codeOf('// the surname'))).toBe(false);
  });
});
