import { describe, expect, it } from 'vitest';
import { tokenOf } from '../token-of';

const token = (sub: string) =>
  `header.${Buffer.from(JSON.stringify({ sub, name: 'Zoë ÿ?>' })).toString(
    'base64url',
  )}.signature`;

describe('tokenOf', () => {
  it('gives the token of that account only', () => {
    const own = token('did:privy:1');
    expect(tokenOf('did:privy:1', own)).toBe(own);
    expect(tokenOf('did:privy:2', own)).toBeNull();
    expect(tokenOf(null, own)).toBeNull();
  });

  it('gives none for what is not a token', () => {
    for (const other of [null, '', 'x', 'a.b.c'])
      expect(tokenOf('did:privy:1', other)).toBeNull();
  });
});
