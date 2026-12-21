import { describe, expect, it } from 'vitest';
import {
  NICKNAME_MAX_LENGTH,
  nicknameBase,
  nicknameCandidates,
  slugFromNickname,
} from '../nickname';

describe('nicknameBase', () => {
  it.each([
    ['Ada', 'Ada'],
    ['Zoë', 'Zoe'],
    ['Søren', 'Soren'],
    ['Łukasz', 'Lukasz'],
    ["D'Arcy", 'DArcy'],
    ['  Jean Pierre ', 'Jean-Pierre'],
    ['Anna Maria Luisa', 'Anna-Maria-L'],
    ['Bartholomew Xavier', 'Bartholomew'],
    ['Мария', 'member'],
    ['🌱', 'member'],
  ])('%s gives %s', (name, expected) => {
    expect(nicknameBase(name)).toBe(expected);
  });
});

describe('nicknameCandidates', () => {
  it('keeps every candidate different and within the limit', () => {
    let n = 1000;
    const all = nicknameCandidates('Bartholomew Xavier', () => String(n++));
    expect(all.slice(0, 3)).toEqual([
      'Bartholomew',
      'Bartholomew2',
      'Bartholomew3',
    ]);
    expect(all.at(-1)).toBe('Bartholo1004');
    expect(new Set(all.map(slugFromNickname)).size).toBe(all.length);
    for (const nickname of all) {
      expect(nickname.length).toBeLessThanOrEqual(NICKNAME_MAX_LENGTH);
      expect(slugFromNickname(nickname)).toMatch(/^[a-z0-9][a-z0-9-]*$/);
    }
  });
});
