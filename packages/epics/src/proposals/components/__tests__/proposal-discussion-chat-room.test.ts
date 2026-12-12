import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  new URL('../proposal-discussion-chat.tsx', import.meta.url),
  'utf8',
);
const mutations = readFileSync(
  new URL(
    '../../../../../core/src/governance/server/mutations.ts',
    import.meta.url,
  ),
  'utf8',
);

describe('proposal discussion room persistence', () => {
  it('adopts the canonical room the document already stored', () => {
    expect(source).toContain('updated?.chatRoomId?.trim()');
    expect(source).toContain('return kept || roomId');
  });

  it('does not import quest room helpers into the vote server action', () => {
    expect(mutations).not.toContain('link-quest-room');
    expect(mutations).not.toContain('linkDocumentChatRoomIfNone');
  });
});
