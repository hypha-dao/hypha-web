import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { schemaEditPerson } from '../validation';

describe('schemaEditPerson', () => {
  it('drops the wallet address and account id, so a profile edit cannot write them', () => {
    const parsed = schemaEditPerson.parse({
      id: 7,
      name: 'Ada',
      surname: 'Lovelace',
      nickname: 'ada',
      address: '0x1111111111111111111111111111111111111111',
      sub: 'did:privy:someone-else',
    });
    expect(parsed).not.toHaveProperty('address');
    expect(parsed).not.toHaveProperty('sub');
  });
});
