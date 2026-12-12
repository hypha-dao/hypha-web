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
const questServerIndex = readFileSync(
  new URL(
    '../../../../../core/src/space-quests/server/index.ts',
    import.meta.url,
  ),
  'utf8',
);
const ensureQuestRoom = readFileSync(
  new URL(
    '../../../../../core/src/space-quests/server/ensure-quest-room.ts',
    import.meta.url,
  ),
  'utf8',
);
const coreServer = readFileSync(
  new URL('../../../../../core/src/server.ts', import.meta.url),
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

  it('never empty-SET when the vote action is called with only a slug', () => {
    expect(mutations).toContain('omitUndefinedValues');
    expect(mutations).toContain('or(isNull(documents.chatRoomId)');
    expect(mutations).not.toMatch(/\.set\(\{\s*\.\.\.rest\s*\}\)/);
  });

  it('loads quest room provision after matrix/server, not from the space-quests barrel', () => {
    expect(questServerIndex).not.toMatch(
      /export \* from '\.\/ensure-quest-room'/,
    );
    expect(ensureQuestRoom).not.toContain("from '../../server'");
    expect(coreServer).toContain(
      "from './space-quests/server/ensure-quest-room'",
    );
    const matrixExport = coreServer.indexOf("export * from './matrix/server'");
    const questRoomExport = coreServer.indexOf(
      "from './space-quests/server/ensure-quest-room'",
    );
    expect(matrixExport).toBeGreaterThan(-1);
    expect(questRoomExport).toBeGreaterThan(matrixExport);
  });
});
