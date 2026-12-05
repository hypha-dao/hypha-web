import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sidePanel = readFileSync(
  resolve(__dirname, '../../spaces/components/network-side-panel.tsx'),
  'utf8',
);
const headerTrigger = readFileSync(
  resolve(__dirname, '../human-sidebar-trigger.tsx'),
  'utf8',
);
const openPublicChatHook = readFileSync(
  resolve(__dirname, '../use-open-space-public-chat.ts'),
  'utf8',
);
const humanRightPanel = readFileSync(
  resolve(__dirname, '../human-right-panel.tsx'),
  'utf8',
);

describe('all-spaces map chat entry points', () => {
  it('opens the public channel from the map Connect button', () => {
    expect(sidePanel).toContain('useOpenSpacePublicChat');
    expect(sidePanel).toContain('void openPublicChat({');
    expect(sidePanel).toContain('slug: focusedSlug');
    expect(sidePanel).toContain('memberRoomId: focusedRoomId');
    expect(sidePanel).not.toMatch(/openCoherenceChat\(\s*focusedRoomId/);
    expect(sidePanel).toContain("error === 'matrix'");
    expect(sidePanel).toContain("tCommon('signIn')");
    expect(sidePanel).toContain("tChat('failedToJoinRoom')");
    expect(sidePanel).not.toContain('alert(');
  });

  it('opens the public channel from the header icon for a map-selected space', () => {
    expect(headerTrigger).toContain('useOpenSpacePublicChat');
    expect(headerTrigger).toContain('if (focusedSpaceChat?.slug)');
    expect(headerTrigger).toContain('void openPublicChat({');
    expect(headerTrigger).toContain('slug: focusedSpaceChat.slug');
    expect(headerTrigger).toContain('memberRoomId: focusedSpaceChat.roomId');
    expect(headerTrigger).not.toMatch(
      /openCoherenceChat\(\s*focusedSpaceChat\.roomId/,
    );
    expect(headerTrigger).toContain("publicChatError === 'matrix'");
    expect(headerTrigger).toContain("tCommon('signIn')");
    expect(headerTrigger).toContain("t('failedToJoinRoom')");
    expect(headerTrigger).not.toContain('alert(');
  });

  it('refuses a public alias that still points at the member room', () => {
    expect(openPublicChatHook).toContain('waitForAcceptedPublicRoomId({');
    expect(openPublicChatHook).not.toContain('distinctPublicRoomId');
    expect(openPublicChatHook).toContain(
      "throw new Error('Public channel resolved to the space channel')",
    );
    expect(humanRightPanel).toContain('if (coherencePublic)');
    expect(humanRightPanel).toContain(
      'await matrixRef.current.ensurePublicRoom(',
    );
    expect(humanRightPanel).toContain('waitForAcceptedPublicRoomId({');
    expect(humanRightPanel).not.toContain('distinctPublicRoomId');
    expect(humanRightPanel).toContain('acceptEnsuredPublicRoomId(');
    // A public channel is never a direct conversation (the condition may wrap).
    expect(humanRightPanel).toMatch(
      /isDirectConversation =\s*mode === 'coherence' &&\s*!coherencePublic &&\s*!coherenceSlug\?\.trim\(\)/,
    );
    expect(humanRightPanel).toContain('recovered?.getType() ?? null');
    // The space-loading guard waits only for a public open or a non-thread
    // open without a room id, and never once the public room id is known.
    const spaceLoadingGuard = humanRightPanel.search(
      /openingSpaceSlug &&\s*isSpaceLoading &&\s*\(coherencePublic \|\|\s*\(!coherenceRoomId\?\.trim\(\) &&\s*!signalThreadJoin\)\) &&\s*!knownPublicRoomId/,
    );
    expect(spaceLoadingGuard).toBeGreaterThan(-1);
    expect(
      humanRightPanel.indexOf(
        'matrixRef.current.unregisterRoomListener(previousRoomId)',
      ),
    ).toBeLessThan(spaceLoadingGuard);
    // Later terms (quest, signal thread) were added to this branch.
    expect(humanRightPanel).toMatch(
      /\} else if \(\s*!targetRoomId &&\s*openingSpaceSlug &&/,
    );
    expect(humanRightPanel).toContain(
      'coherenceSpaceSlug?.trim() || routeSpaceSlug || undefined',
    );
    expect(humanRightPanel).toContain(
      'coherencePublic &&\n                loadedRoomIsPublic &&',
    );
    expect(humanRightPanel).toContain(
      "{t('publicRoomTitle')} — {t('publicWelcome')}",
    );
    expect(humanRightPanel).toContain(
      'matrixRef.current.unregisterRoomListener(previousRoomId)',
    );
    expect(humanRightPanel).toMatch(
      /const chatComposerLocked =\s+isJoining \|\|/,
    );
  });
});
