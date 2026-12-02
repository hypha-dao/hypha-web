import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Browser, Page } from '@playwright/test';

const repoRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../../',
);

const chrome = [
  '/usr/local/bin/google-chrome',
  '/usr/bin/google-chrome',
  '/opt/google/chrome/chrome',
].find((path) => existsSync(path));

async function withPreviewPage(
  run: (page: Page) => Promise<void>,
): Promise<void> {
  const esbuild = await import('esbuild');
  const { chromium } = await import('@playwright/test');
  const outfile = join(
    tmpdir(),
    `quest-participant-combobox-preview-${process.pid}-${Date.now()}.js`,
  );
  await esbuild.build({
    absWorkingDir: repoRoot,
    entryPoints: [
      'packages/epics/src/space-quests/components/__tests__/quest-participant-combobox.preview.tsx',
    ],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    outfile,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"development"' },
    banner: {
      js: 'var process = { env: { NODE_ENV: "development" } };',
    },
    loader: { '.svg': 'dataurl', '.css': 'empty' },
    logLevel: 'silent',
  });
  const browser: Browser = await chromium.launch({
    executablePath: chrome,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    const page = await browser.newPage();
    await page.setContent(
      '<!doctype html><html><body><div id="root"></div></body></html>',
      { waitUntil: 'load' },
    );
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => {
      pageErrors.push(error.message);
    });
    await page.addScriptTag({ path: outfile });
    if (pageErrors.length > 0) {
      throw new Error(pageErrors.join('\n'));
    }
    await run(page);
  } finally {
    await browser.close();
  }
}

async function openPicker(page: Page) {
  const trigger = page.locator('[role="combobox"]');
  await trigger.click();
  const search = page.getByRole('textbox', {
    name: 'Search participants…',
  });
  expect(await search.count()).toBe(1);
  expect(await search.evaluate((node) => node === document.activeElement)).toBe(
    true,
  );
  return { trigger, search };
}

describe('quest participant combobox in Chromium', () => {
  it.skipIf(!chrome)(
    'focuses search inside the dialog and filters by typing',
    async () => {
      await withPreviewPage(async (page) => {
        const ariaHiddenWarnings: string[] = [];
        page.on('console', (msg) => {
          const text = msg.text();
          if (text.includes('Blocked aria-hidden')) {
            ariaHiddenWarnings.push(text);
          }
        });

        const { trigger, search } = await openPicker(page);
        expect(
          await search.evaluate((node) =>
            Boolean(node.closest('[role="dialog"]')),
          ),
        ).toBe(true);

        await page.keyboard.type('ada');
        expect(await search.inputValue()).toBe('ada');
        expect(await page.getByText('Ada Lovelace').count()).toBe(1);
        expect(await page.getByText('Grace Hopper').count()).toBe(0);
        expect(
          await page.getByTestId('quest-new-participant-role').inputValue(),
        ).toBe('');

        const role = page.getByTestId('quest-new-participant-role');
        await role.click();
        expect(
          await role.evaluate((node) => node === document.activeElement),
        ).toBe(true);
        await trigger.click();
        await search.click();
        expect(
          await search.evaluate((node) => node === document.activeElement),
        ).toBe(true);
        await search.fill('grace');
        expect(await search.inputValue()).toBe('grace');
        expect(await page.getByText('Grace Hopper').count()).toBe(1);
        expect(await page.getByText('Ada Lovelace').count()).toBe(0);

        await page.getByText('Grace Hopper').click();
        expect(await trigger.getAttribute('aria-expanded')).toBe('false');
        expect(
          await trigger.evaluate((node) => node === document.activeElement),
        ).toBe(true);

        await trigger.click();
        expect(
          await search.evaluate((node) => node === document.activeElement),
        ).toBe(true);
        await page.keyboard.press('Escape');
        expect(await trigger.getAttribute('aria-expanded')).toBe('false');
        expect(
          await trigger.evaluate((node) => node === document.activeElement),
        ).toBe(true);
        expect(ariaHiddenWarnings).toEqual([]);
      });
    },
    60_000,
  );

  it.skipIf(!chrome)(
    'Tab closes the picker and moves focus to the following input',
    async () => {
      await withPreviewPage(async (page) => {
        const { trigger, search } = await openPicker(page);
        await search.press('Tab');
        expect(await trigger.getAttribute('aria-expanded')).toBe('false');
        expect(
          await page
            .getByTestId('quest-new-participant-role')
            .evaluate((node) => node === document.activeElement),
        ).toBe(true);
      });
    },
    60_000,
  );

  it.skipIf(!chrome)(
    'Shift+Tab closes the picker and moves focus to the previous input',
    async () => {
      await withPreviewPage(async (page) => {
        const { trigger, search } = await openPicker(page);
        await search.press('Shift+Tab');
        expect(await trigger.getAttribute('aria-expanded')).toBe('false');
        expect(
          await page
            .getByTestId('quest-preceding-field')
            .evaluate((node) => node === document.activeElement),
        ).toBe(true);
      });
    },
    60_000,
  );
});
