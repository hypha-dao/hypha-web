import { describe, expect, it } from 'vitest';
import { operationSummary } from '../summary';

const INPUT = {
  title: 'Tidepool',
  description: 'A place',
  slug: 'tidepool',
  sandbox: false,
  unity: 80,
  quorum: 50,
  votingPowerSource: 2,
  exitMethod: 1,
  joinMethod: 0,
  access: 0,
  discoverability: 1,
};

describe('operation summary', () => {
  it('words a live Space and its choices as copy keys, the texts as sent', () => {
    expect(operationSummary('space.create', INPUT).fields).toEqual([
      { name: 'kind', choice: 'kind.space' },
      { name: 'title', text: 'Tidepool' },
      { name: 'description', text: 'A place' },
      { name: 'slug', text: 'tidepool' },
      { name: 'join', choice: 'join.open' },
      { name: 'access', choice: 'level.public' },
      { name: 'discoverability', choice: 'level.network' },
    ]);
  });

  it('falls back to the safest wording for a value it does not know', () => {
    const fields = operationSummary('space.create', {
      ...INPUT,
      joinMethod: 9,
      access: 9,
      discoverability: 9,
    }).fields;
    expect(fields.slice(4)).toEqual([
      { name: 'join', choice: 'join.other' },
      { name: 'access', choice: 'level.space' },
      { name: 'discoverability', choice: 'level.space' },
    ]);
  });
});
