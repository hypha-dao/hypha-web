import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  resolve(__dirname, '../panel-wrap-layout.tsx'),
  'utf8',
);

function rightPanelSidebarOnOpenChangeBody() {
  const match = source.match(
    /open=\{rightOpen\}\s+onOpenChange=\{\(open\) => \{([\s\S]*?)\n {8}\}\}/,
  );
  expect(match?.[1]).toBeTruthy();
  return match![1];
}

describe('AI panel below xl', () => {
  it('closes only the nav overlay below xl, so sparkles can keep chat open', () => {
    expect(source).toContain('DESKTOP_CHROME_BREAKPOINT_PX');
    expect(source).toMatch(
      /const sync = \(\) => \{[\s\S]*?if \(mq\.matches\) return;[\s\S]*?setLeftOverlayVisible\(false\);/,
    );
    const syncBody = source.match(
      /const sync = \(\) => \{([\s\S]*?)\n    \};/,
    )?.[1];
    expect(syncBody).toBeTruthy();
    expect(syncBody).not.toContain('setLeftOpen(false)');
  });

  it('opens AI as a right sheet below xl without flipping the left Sidebar side', () => {
    expect(source).toContain('useRightAiSheet');
    expect(source).toMatch(/sheetSide=\{useRightAiSheet \? 'right' : 'left'\}/);
    expect(source).toMatch(/forceSheet=\{useRightAiSheet\}/);
    // Shared Sidebar stays left-docked — flipping `side` moved the icon rail.
    expect(source).toMatch(/<Sidebar[\s\S]*?side="left"[\s\S]*?sheetSide=/);
    expect(source).not.toMatch(/side=\{useRightAiSheet \? 'right' : 'left'\}/);
  });

  it('sizes the iPad AI right sheet like the messages panel, not full width', () => {
    expect(source).toContain('RIGHT_SIDEBAR_WIDTH');
    // Phone keeps 100vw; iPad forceSheet uses the messages right width.
    expect(source).toMatch(
      /useRightAiSheet[\s\S]*?isMobileViewport[\s\S]*\? '100vw'[\s\S]*?: RIGHT_SIDEBAR_WIDTH/,
    );
  });
});

describe('chat panel open from Messages', () => {
  it('sets the right panel open instead of toggling it', () => {
    const body = rightPanelSidebarOnOpenChangeBody();
    expect(body).toMatch(/if \(open\) \{\s*openHumanChatPanel\(\);/);
    expect(body).toMatch(/else \{\s*closeHumanChatPanel\(\);/);
    expect(body).not.toContain('toggleRight()');
    expect(body).not.toContain('if (open !== rightOpen)');
  });

  it('opens the Human panel for inbox ?spaceChat= and ?signal= deep links', () => {
    expect(source).toContain('function HumanChatDeepLinkOpener');
    expect(source).toContain("searchParams?.get('spaceChat')");
    expect(source).toContain("searchParams?.get('signal')");
    expect(source).toContain('getDhoSpaceSlugFromPathname(pathname)');
    expect(source).toContain("spaceChatDeepLink === 'network'");
    expect(source).toContain('isNetworkPath(pathname)');
    expect(source).toMatch(/opensSignal[\s\S]*openHumanChatPanel\(\)/);
    expect(source).toContain('<HumanChatDeepLinkOpener />');
  });
});
