import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  SPACE_OVERVIEW_ASK_PROVIDER_CLASS,
  SPACE_OVERVIEW_ASK_PROVIDER_STYLE,
  SPACE_OVERVIEW_ASK_SECTION_CLASS,
} from '../space-overview-ask-chrome';

const here = dirname(fileURLToPath(import.meta.url));
const leadSource = readFileSync(
  resolve(here, '../space-overview-lead.tsx'),
  'utf8',
);
const panelSource = readFileSync(
  resolve(here, '../../../common/ai-left-panel.tsx'),
  'utf8',
);

function hasRightEdgeDivider(className: string) {
  return (
    /\bborder-r\b/.test(className) ||
    /\blg:border-r\b/.test(className) ||
    /\bdivide-x\b/.test(className)
  );
}

describe('Space Overview Ask embed chrome', () => {
  it('does not put a right-edge divider on the Overview Ask section', () => {
    expect(hasRightEdgeDivider(SPACE_OVERVIEW_ASK_SECTION_CLASS)).toBe(false);
    expect(hasRightEdgeDivider(SPACE_OVERVIEW_ASK_PROVIDER_CLASS)).toBe(false);
    expect(SPACE_OVERVIEW_ASK_PROVIDER_CLASS.split(' ')).toEqual(
      expect.arrayContaining(['flex-col', 'overflow-x-clip', 'w-full']),
    );
    expect(SPACE_OVERVIEW_ASK_SECTION_CLASS.split(' ')).toEqual(
      expect.arrayContaining(['overflow-x-clip', 'w-full']),
    );
  });

  it('overrides the nested SidebarProvider dock width and header rule', () => {
    expect(SPACE_OVERVIEW_ASK_PROVIDER_STYLE).toEqual({
      '--sidebar-width': '100%',
    });
    expect(leadSource).toContain('SPACE_OVERVIEW_ASK_PROVIDER_CLASS');
    expect(leadSource).toContain('SPACE_OVERVIEW_ASK_PROVIDER_STYLE');
    expect(leadSource).toContain('data-space-overview-ask');
    const askStart = leadSource.indexOf("if (part === 'ask')");
    const askReturn = leadSource.slice(
      askStart,
      leadSource.indexOf('data-space-overview-around'),
    );
    expect(askReturn).toContain('data-space-overview-ask');
    expect(askReturn).not.toContain('border-b border-border');
    expect(askReturn).not.toContain('border-r');
    expect(askReturn).not.toContain('divide-x');
  });

  it('keeps the docked Ask icon-rail divider off the page embed only', () => {
    expect(panelSource).toContain(
      'flex min-h-[24rem] w-full min-w-0 flex-col overflow-x-clip bg-transparent [&_[data-sidebar=header]]:hidden [&_[data-sidebar=content]]:overflow-x-hidden [&_[data-collapsible=icon]]:hidden',
    );
    expect(panelSource).toContain(
      'border-r border-border xl:flex ${NAV_CHROME_SURFACE_CLASS}',
    );
  });
});
