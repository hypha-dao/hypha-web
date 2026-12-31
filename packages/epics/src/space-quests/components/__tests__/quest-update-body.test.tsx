// @vitest-environment jsdom

import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { QuestUpdateBody } from '../quest-update-body';

type Sentinel = { __questUpdateSentinel?: number };

afterEach(() => {
  cleanup();
  delete (globalThis as Sentinel).__questUpdateSentinel;
});

function body(text: string) {
  return render(<QuestUpdateBody text={text} />).container;
}

describe('quest update body', () => {
  it('keeps paragraphs apart instead of joining them into one', () => {
    const container = body('First paragraph.\n\nSecond paragraph.');
    expect(
      [...container.querySelectorAll('p')].map((node) => node.textContent),
    ).toEqual(['First paragraph.', 'Second paragraph.']);
  });

  it('keeps a single line break typed in the composer', () => {
    const container = body('Done today:\nfixed the form');
    const paragraphs = container.querySelectorAll('p');
    expect(paragraphs).toHaveLength(1);
    expect(paragraphs[0]?.textContent).toBe('Done today:\nfixed the form');
    // The break is in the text. This class is what makes the browser show it.
    expect(paragraphs[0]?.className).toContain('whitespace-pre-line');
  });

  it('keeps a single line break inside a list item', () => {
    const container = body('- first line\n  second line');
    const item = container.querySelector('li');
    expect(item?.textContent).toBe('first line\nsecond line');
    // The break is in the text. This class is what makes the browser show it.
    expect(item?.className).toContain('whitespace-pre-line');
    cleanup();

    const numbered = body('1. **first** line\n   second `code` line');
    expect(numbered.querySelector('li')?.textContent).toBe(
      'first line\nsecond code line',
    );
    expect(numbered.querySelector('li')?.className).toContain(
      'whitespace-pre-line',
    );
  });

  it('adds no line break between the blocks of a list item', () => {
    // An item with a list or paragraphs of its own has a break between them
    // in the markup. Its paragraphs keep their line breaks themselves.
    const nested = body('- parent\n  - child line\n    more child');
    const [parent, child] = [...nested.querySelectorAll('li')];
    expect(parent?.querySelector('ul')).toBeTruthy();
    expect(parent?.className).not.toContain('whitespace-pre-line');
    expect(child?.textContent).toBe('child line\nmore child');
    expect(child?.className).toContain('whitespace-pre-line');
    cleanup();

    const loose = body('- first line\n  second line\n\n  next paragraph');
    const item = loose.querySelector('li');
    expect(item?.className).not.toContain('whitespace-pre-line');
    const paragraphs = [...(item?.querySelectorAll('p') ?? [])];
    expect(paragraphs.map((node) => node.textContent)).toEqual([
      'first line\nsecond line',
      'next paragraph',
    ]);
    for (const paragraph of paragraphs) {
      expect(paragraph.className).toContain('whitespace-pre-line');
    }
  });

  it('renders bulleted and numbered lists', () => {
    const container = body(
      [
        'Shipped:',
        '- the RSVP form',
        '- the reminder email',
        '',
        '1. review',
        '2. release',
      ].join('\n'),
    );
    const bullets = container.querySelector('ul');
    const numbers = container.querySelector('ol');
    expect(
      [...(bullets?.querySelectorAll('li') ?? [])].map((li) => li.textContent),
    ).toEqual(['the RSVP form', 'the reminder email']);
    expect(
      [...(numbers?.querySelectorAll('li') ?? [])].map((li) => li.textContent),
    ).toEqual(['review', 'release']);
    expect(bullets?.className).toContain('list-disc');
    expect(numbers?.className).toContain('list-decimal');
    expect(container.querySelector('p')?.textContent).toBe('Shipped:');
  });

  it('keeps the numbers of a list that does not start at 1', () => {
    const container = body('3. Review\n4. Release');
    const list = container.querySelector('ol');
    expect(list?.getAttribute('start')).toBe('3');
    expect(
      [...(list?.querySelectorAll('li') ?? [])].map((li) => li.textContent),
    ).toEqual(['Review', 'Release']);
    // A list from 1 is numbered as before.
    cleanup();
    const fromOne = body('1. Review\n2. Release').querySelector('ol');
    expect(fromOne?.getAttribute('start') ?? '1').toBe('1');
    expect(fromOne?.className).toBe(list?.className);
    expect(
      [...(fromOne?.querySelectorAll('li') ?? [])].map((li) => li.textContent),
    ).toEqual(['Review', 'Release']);
  });

  it('renders inline code and a fenced block with its line breaks', () => {
    const container = body(
      [
        'Run `pnpm test` first.',
        '',
        '```ts',
        'const total = 1;',
        'if (total < 2) { ship(); }',
        '```',
      ].join('\n'),
    );
    expect(container.querySelector('p code')?.textContent).toBe('pnpm test');
    const block = container.querySelector('pre');
    expect(block?.querySelector('code')?.textContent).toBe(
      'const total = 1;\nif (total < 2) { ship(); }\n',
    );
    // Without a class the CSS reset shows a block exactly like body text.
    expect(block?.className).toContain('overflow-x-auto');
    expect(container.textContent).not.toContain('```');
  });

  it('renders headings, emphasis and quotes', () => {
    const container = body(
      ['## Status', '', 'A **bold** and *italic* note.', '', '> A quote'].join(
        '\n',
      ),
    );
    expect(container.querySelector('h2')?.textContent).toBe('Status');
    expect(container.querySelector('h2')?.className).toContain('font-semibold');
    expect(container.querySelector('strong')?.textContent).toBe('bold');
    expect(container.querySelector('em')?.textContent).toBe('italic');
    expect(container.querySelector('blockquote')?.textContent).toContain(
      'A quote',
    );
    expect(container.textContent).not.toContain('**');
    expect(container.textContent).not.toContain('##');
  });

  it('links http(s) addresses and drops any other link target', () => {
    const container = body(
      [
        'See https://example.com/update-sentinel and',
        '[the plan](https://example.com/plan-sentinel) or',
        '[a trap](javascript:alert(1)).',
      ].join(' '),
    );
    const links = [...container.querySelectorAll('a')];
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://example.com/update-sentinel',
      'https://example.com/plan-sentinel',
    ]);
    for (const link of links) {
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noreferrer');
    }
    expect(container.textContent).toContain('a trap');
    expect(container.innerHTML).not.toContain('javascript:');
  });

  it('shows expressions, JSX and HTML as typed and runs none of them', () => {
    const container = body(
      [
        "{(globalThis.__questUpdateSentinel = 1, '')}",
        '<script>globalThis.__questUpdateSentinel = 2</script>',
        '<QuestUpdateProbe />',
        '<img src="https://example.com/pixel-sentinel.png" onerror="globalThis.__questUpdateSentinel = 3">',
      ].join('\n\n'),
    );
    expect((globalThis as Sentinel).__questUpdateSentinel).toBeUndefined();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('questupdateprobe')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain(
      'globalThis.__questUpdateSentinel = 1',
    );
    expect(container.textContent).toContain('<QuestUpdateProbe />');
  });

  it('shows the label of a picture and loads nothing', () => {
    const container = body(
      '![Board screenshot](https://example.com/board-sentinel.png)',
    );
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toBe('Board screenshot');
  });

  it('shows the characters the editor escaped, without the slashes', () => {
    const container = body('Keep \\[QA\\] and 2 &gt; 1');
    expect(container.textContent).toBe('Keep [QA] and 2 > 1');
  });

  it('shows an escaped brace or bracket as the character, not as an entity', () => {
    expect(body('Hello \\{name\\}').textContent).toBe('Hello {name}');
    cleanup();
    const container = body('Use \\<div> here');
    expect(container.textContent).toBe('Use <div> here');
    // The only div is the frame around the text: the typed one made no element.
    expect(container.querySelectorAll('div')).toHaveLength(1);
  });

  it('keeps the text of a code span that holds a backtick', () => {
    const container = body('Run ``a < ` b {x}`` then <c>');
    expect(container.querySelector('code')?.textContent).toBe('a < ` b {x}');
    expect(container.textContent).toBe('Run a < ` b {x} then <c>');
  });

  it('renders nothing for an empty text', () => {
    const container = body('  \n ');
    expect(container.querySelector('[data-testid="quest-update-body"]')).toBe(
      null,
    );
  });
});
