import { describe, expect, it } from 'vitest';

import { timelinePeopleMxids } from '../timeline-people';

const ADA = '@prod_privy_did_privy_ada:example.org';
const BEN = '@prod_privy_did_privy_ben:example.org';
const CY = '@prod_privy_did_privy_cy:example.org';
const DEE = '@prod_privy_did_privy_dee:example.org';

const text = (value: string) => [{ type: 'text', text: value }];

describe('timelinePeopleMxids', () => {
  it('lists who wrote, who is quoted and who is mentioned, each once', () => {
    expect(
      timelinePeopleMxids([
        { senderMatrixId: ADA, parts: text(`${BEN} ${CY} please review`) },
        {
          senderMatrixId: BEN,
          replyTo: { sourceUserId: ADA },
          mentionedUserIds: [DEE],
          parts: text('on it'),
        },
      ]),
    ).toEqual([BEN, ADA, DEE, CY]);
  });

  it('reads a mention from the text when the event lists none', () => {
    expect(
      timelinePeopleMxids([
        {
          senderMatrixId: ADA,
          mentionedUserIds: [],
          parts: [{ type: 'image' }, ...text(`thanks ${BEN}`)],
        },
      ]),
    ).toEqual([ADA, BEN]);
  });

  it('starts from the newest message and stops at the limit', () => {
    const messages = [
      { senderMatrixId: ADA },
      { senderMatrixId: BEN },
      { senderMatrixId: CY },
    ];
    expect(timelinePeopleMxids(messages, { limit: 2 })).toEqual([CY, BEN]);
  });

  it('leaves out the people who already have a name, without using up the limit', () => {
    const messages = [
      { senderMatrixId: ADA },
      { senderMatrixId: BEN },
      { senderMatrixId: CY },
    ];
    expect(
      timelinePeopleMxids(messages, {
        limit: 2,
        skip: (id) => id === CY,
      }),
    ).toEqual([BEN, ADA]);
  });

  it('ignores what is not a Matrix user id', () => {
    expect(
      timelinePeopleMxids([
        { senderMatrixId: '  ' },
        { senderMatrixId: 'ada' },
        { senderMatrixId: null, parts: text('no one here') },
        { parts: [{ type: 'text', text: 42 }] },
      ]),
    ).toEqual([]);
  });
});
