import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../../../',
);

const chrome = [
  '/usr/local/bin/google-chrome',
  '/usr/bin/google-chrome',
  '/opt/google/chrome/chrome',
].find((path) => existsSync(path));

describe('quest participant combobox in Chromium', () => {
  it.skipIf(!chrome)(
    'focuses search inside the dialog and filters by typing',
    async () => {
      const esbuild = await import('esbuild');
      const { chromium } = await import('@playwright/test');
      const outfile = join(tmpdir(), 'quest-participant-combobox-preview.js');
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
      const browser = await chromium.launch({
        executablePath: chrome,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
      });
      try {
        const page = await browser.newPage();
        const ariaHiddenWarnings: string[] = [];
        page.on('console', (msg) => {
          const text = msg.text();
          if (text.includes('Blocked aria-hidden')) {
            ariaHiddenWarnings.push(text);
          }
        });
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

        const trigger = page.locator('[role="combobox"]');
        await trigger.click();

        const search = page.getByRole('textbox', {
          name: 'Search participants…',
        });
        expect(await search.count()).toBe(1);
        expect(
          await search.evaluate((node) => node === document.activeElement),
        ).toBe(true);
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
      } finally {
        await browser.close();
      }
    },
    60_000,
  );
});
