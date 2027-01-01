import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  resolve(__dirname, '../panel-wrap-layout.tsx'),
  'utf8',
);
const dualBridgeSource = readFileSync(
  resolve(__dirname, '../panel-main-column-scroll-bridge.tsx'),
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
      /const sync = \(\) => \{([\s\S]*?)\n {4}\};/,
    )?.[1];
    expect(syncBody).toBeTruthy();
    expect(syncBody).not.toContain('setLeftOpen(false)');
  });

  it('opens AI from the right below xl: phone sheet, iPad docked rail', () => {
    expect(source).toContain('presentAiFromRight');
    expect(source).toContain('forceAiSheet');
    expect(source).toContain('dockAiOnRight');
    // Phone keeps an overlay sheet from the right.
    expect(source).toMatch(/forceSheet=\{forceAiSheet\}/);
    expect(source).toMatch(/sheetSide=\{forceAiSheet \? 'right' : 'left'\}/);
    // iPad docks on the right like messages — page scroll + footer stay.
    expect(source).toMatch(/side=\{dockAiOnRight \? 'right' : 'left'\}/);
    expect(source).toMatch(/aiDockSide=\{dockAiOnRight \? 'right' : 'left'\}/);
    expect(dualBridgeSource).toContain('aiDockSide');
    expect(dualBridgeSource).toMatch(/side=\{aiDockSide\}/);
    expect(dualBridgeSource).toMatch(
      /mobileWidth=\{forceAiSheet && leftOpen \? '100vw' : undefined\}/,
    );
  });

  it('uses the messages panel width when AI docks on iPad', () => {
    expect(source).toContain('RIGHT_SIDEBAR_WIDTH');
    expect(source).toMatch(
      /dockAiOnRight[\s\S]*\? RIGHT_SIDEBAR_WIDTH[\s\S]*: dockIconRailBesideAi/,
    );
  });

  it('keeps left inset clear when Ask docks on the right', () => {
    // Otherwise the main column shifts right and leaves an empty left band
    // while the fixed Ask panel paints on the right.
    expect(source).toMatch(
      /fallbackSidebarLeftPx =[\s\S]*dockAiOnRight[\s\S]*\? '0px'/,
    );
    expect(source).toMatch(
      /fallbackSidebarRightPx =[\s\S]*dockAiOnRight && leftExpanded[\s\S]*\? leftExpandedSidebarWidth/,
    );
    expect(source).toMatch(
      /sideActive: Boolean\(effectiveLeft\) && !dockAiOnRight/,
    );
    expect(source).toMatch(
      /sideActive: Boolean\(effectiveRight\) \|\| dockAiOnRight/,
    );
  });
});

describe('right-docked sidebar gap order', () => {
  it('puts the in-flow gap after the main column when side is right', () => {
    const sidebarSource = readFileSync(
      resolve(__dirname, '../../../../ui/src/sidebar.tsx'),
      'utf8',
    );
    expect(sidebarSource).toMatch(/side === 'right' && 'order-last'/);
  });
});

describe('documentElement panel attrs across compact resize', () => {
  it('does not clear data-app-left-rail when compact mode flips', () => {
    // Compact-mode cleanup used to remove LEFT_RAIL_ATTR; after phone→desktop
    // resize the set-effect did not re-run, so Home kept a stray Sparkles rail.
    const compactCleanup = source.match(
      /root\.setAttribute\(\s*PANEL_COMPACT_ATTR[\s\S]*?return \(\) => \{([\s\S]*?)\n {4}\};\n {2}\}, \[isCompactPanels/,
    )?.[1];
    expect(compactCleanup).toBeTruthy();
    expect(compactCleanup).toContain('PANEL_COMPACT_ATTR');
    expect(compactCleanup).toContain('data-mutually-exclusive-panels');
    expect(compactCleanup).not.toContain('LEFT_RAIL_ATTR');
    expect(compactCleanup).not.toContain('PANEL_OPEN_ATTR');
    expect(compactCleanup).not.toContain('LEFT_PANEL_EXPANDED_ATTR');
    expect(source).toMatch(
      /root\.setAttribute\(LEFT_RAIL_ATTR, effectiveLeft \? 'true' : 'false'\);\s*return \(\) => \{[\s\S]*?LEFT_RAIL_ATTR/,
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
    expect(source).toContain("spaceChatDeepLink === 'space'");
    expect(source).toContain("spaceChatDeepLink === 'ecosystem'");
    expect(source).toContain("spaceChatDeepLink === 'public'");
    expect(source).toContain('isNetworkPath(pathname)');
    expect(source).toMatch(/opensSignal[\s\S]*openHumanChatPanel\(/);
    expect(source).toContain('<HumanChatDeepLinkOpener />');
  });
});
