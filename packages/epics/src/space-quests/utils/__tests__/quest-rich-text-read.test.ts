import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as full from '../quest-rich-text';
import * as read from '../quest-rich-text-read';

/**
 * `quest-rich-text-read` is the read-only half of the quest rich text
 * helpers. A read-only view (a quest proposal, the quest list, an update's
 * detail) imports it, so the editor's markdown libraries (TipTap) stay out of
 * that view. `quest-rich-text` adds the save helper, which needs them.
 */
describe('quest rich text: read-only module', () => {
  it('quest-rich-text re-exports the same functions, not copies', () => {
    expect(full.parseQuestRichText).toBe(read.parseQuestRichText);
    expect(full.questRichTextPlain).toBe(read.questRichTextPlain);
    expect(full.tokenizeQuestInlineMarkdown).toBe(
      read.tokenizeQuestInlineMarkdown,
    );
  });

  it('exports the read helpers only', () => {
    expect(Object.keys(read).sort()).toEqual([
      'parseQuestRichText',
      'questRichTextPlain',
      'tokenizeQuestInlineMarkdown',
    ]);
    expect(Object.keys(full).sort()).toEqual([
      'parseQuestRichText',
      'questRichTextPlain',
      'storedQuestPlainField',
      'storedQuestRichText',
      'tokenizeQuestInlineMarkdown',
    ]);
  });

  it('reads what the editor stored', () => {
    const stored = full.storedQuestRichText(
      '## Goal\n\n**Ship** the *pilot* with [partners](https://example.org/p)\n\n- first\n- second',
    );
    expect(read.parseQuestRichText(stored)).toEqual([
      {
        type: 'heading',
        level: 2,
        tokens: [{ type: 'text', value: 'Goal' }],
      },
      {
        type: 'p',
        tokens: [
          { type: 'bold', value: 'Ship' },
          { type: 'text', value: ' the ' },
          { type: 'italic', value: 'pilot' },
          { type: 'text', value: ' with ' },
          { type: 'link', label: 'partners', url: 'https://example.org/p' },
        ],
      },
      {
        type: 'ul',
        items: [
          [{ type: 'text', value: 'first' }],
          [{ type: 'text', value: 'second' }],
        ],
      },
    ]);
    expect(read.questRichTextPlain(stored)).toBe(
      'Goal\nShip the pilot with partners\nfirst\nsecond',
    );
  });
});

/**
 * Which module a file imports decides what a read-only view downloads, and
 * only the source shows it: the output is the same either way.
 */
describe('quest rich text: import guard', () => {
  const utils = join(dirname(fileURLToPath(import.meta.url)), '..');
  const source = (file: string) => readFileSync(join(utils, file), 'utf8');
  /** Module specifiers of every `import` / `export … from`, static or dynamic. */
  const imports = (text: string) =>
    [
      ...text.matchAll(
        /(?:^|\n)\s*(?:import|export)\s[^'";]*?from\s+['"]([^'"]+)['"]/g,
      ),
      ...text.matchAll(/(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g),
      ...text.matchAll(/\b(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/g),
    ].map((match) => match[1] ?? '');

  it('the read-only module imports nothing', () => {
    expect(imports(source('quest-rich-text-read.ts'))).toEqual([]);
  });

  it.each([
    'quest-update-detail.ts',
    '../components/quest-section-markdown.tsx',
    '../components/space-quests-section.tsx',
  ])('%s reads through the read-only module', (file) => {
    const found = imports(source(file));
    expect(found.some((name) => name.endsWith('/quest-rich-text-read'))).toBe(
      true,
    );
    expect(found.filter((name) => name.endsWith('/quest-rich-text'))).toEqual(
      [],
    );
  });

  it('the guard itself finds each kind of import', () => {
    expect(
      imports(
        [
          "import { a } from './quest-rich-text';",
          "import type { B } from '@hypha-platform/ui';",
          "import {\n  c,\n} from '../multi-line';",
          "import './side-effect';",
          "export { d } from './re-export';",
          "const e = await import('./dynamic');",
        ].join('\n'),
      ).sort(),
    ).toEqual([
      '../multi-line',
      './dynamic',
      './quest-rich-text',
      './re-export',
      './side-effect',
      '@hypha-platform/ui',
    ]);
  });
});
