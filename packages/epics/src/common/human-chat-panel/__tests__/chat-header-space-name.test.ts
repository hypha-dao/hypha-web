import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { chatHeaderSpaceName } from '../chat-header-space-name';

const panel = readFileSync(
  resolve(__dirname, '../../human-right-panel.tsx'),
  'utf8',
);

describe('chatHeaderSpaceName', () => {
  it('names the space of a thread under its title', () => {
    expect(
      chatHeaderSpaceName({
        showsSpaceMark: true,
        title: 'Company presentations ready',
        spaceTitle: ' Hypha Energy ',
      }),
    ).toBe('Hypha Energy');
  });

  it('says nothing when the title already is the space', () => {
    expect(
      chatHeaderSpaceName({
        showsSpaceMark: true,
        title: 'hypha energy',
        spaceTitle: 'Hypha Energy',
      }),
    ).toBeUndefined();
  });

  it('says nothing where the header shows no space mark', () => {
    expect(
      chatHeaderSpaceName({
        showsSpaceMark: false,
        title: 'Ada Lovelace',
        spaceTitle: 'Hypha Energy',
      }),
    ).toBeUndefined();
  });

  it('says nothing while the space is not known', () => {
    for (const spaceTitle of [undefined, null, '', '  ']) {
      expect(
        chatHeaderSpaceName({ showsSpaceMark: true, title: 'A', spaceTitle }),
      ).toBeUndefined();
    }
  });
});

describe('chat panel header', () => {
  it('puts the space name on the line under the title', () => {
    expect(panel).toContain(
      'description={dmPeerPresenceDescription ?? headerSpaceName}',
    );
    expect(panel).toMatch(
      /const headerSpaceName = chatHeaderSpaceName\(\{\s*showsSpaceMark: headerThreadSpaceMark && headerSpaceIsThreadSpace,\s*title: headerTitle,\s*spaceTitle: headerThreadSpace\?\.title,/,
    );
  });

  it("leaves the name out when the loaded space is not the thread's own", () => {
    expect(panel).toMatch(
      /const headerSpaceIsThreadSpace =\s*!coherenceSpaceSlug\?\.trim\(\) \|\|\s*coherenceSpaceSlug\.trim\(\)\.toLowerCase\(\) ===\s*space\?\.slug\?\.trim\(\)\.toLowerCase\(\);/,
    );
  });

  it('names the same space as the mark beside it', () => {
    expect(panel).toContain(
      "coherenceChannel === 'ecosystem' ? rootSpace ?? space : space;",
    );
    // Never on a direct chat or in the network room.
    expect(panel).toMatch(
      /const headerThreadSpaceMark =\s*mode === 'coherence' &&\s*!isDirectConversation &&\s*!isNetworkSpaceChat &&/,
    );
  });
});
