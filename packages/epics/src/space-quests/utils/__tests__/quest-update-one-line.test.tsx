// @vitest-environment jsdom

import React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { QuestUpdateBody } from '../../components/quest-update-body';
import { questUpdateOneLine } from '../quest-update-one-line';

afterEach(cleanup);

/** What the update card shows for the same text, on one line. */
function cardText(text: string): string {
  const { container } = render(<QuestUpdateBody text={text} />);
  const shown = (container.textContent ?? '').replace(/\s+/g, ' ').trim();
  cleanup();
  return shown;
}

describe('quest update as one line', () => {
  it('keeps the words of a Markdown update and drops its marks', () => {
    expect(
      questUpdateOneLine(
        [
          '## Status',
          '',
          'RSVP form is **live** for \\[QA\\].',
          '',
          '- Reminder email',
          '- Export as `rsvps.csv`',
          '',
          '> Agreed on the call',
          '',
          '```ts',
          'pnpm test',
          '```',
          '',
          'See [the plan](https://example.com/plan-sentinel).',
        ].join('\n'),
      ),
    ).toBe(
      'Status RSVP form is live for [QA]. Reminder email Export as rsvps.csv Agreed on the call pnpm test See the plan.',
    );
  });

  it('leaves a plain update as it was written', () => {
    expect(questUpdateOneLine('Updated Goal.')).toBe('Updated Goal.');
    expect(
      questUpdateOneLine('Quest proposal accepted — Quest is now Active.'),
    ).toBe('Quest proposal accepted — Quest is now Active.');
    expect(questUpdateOneLine('Renamed to snake_case_name')).toBe(
      'Renamed to snake_case_name',
    );
  });

  it('is empty for a missing text', () => {
    expect(questUpdateOneLine(null)).toBe('');
    expect(questUpdateOneLine('  \n ')).toBe('');
  });

  it('keeps a code span that opens a line, and the words after it', () => {
    expect(questUpdateOneLine('```pnpm test``` passes now')).toBe(
      'pnpm test passes now',
    );
    expect(questUpdateOneLine('Run ``a ` b`` first')).toBe('Run a ` b first');
  });

  it('keeps code as typed instead of reading it as Markdown', () => {
    expect(questUpdateOneLine('```\na * b * c\n```')).toBe('a * b * c');
    expect(questUpdateOneLine('```\n3. retries\n```')).toBe('3. retries');
    expect(questUpdateOneLine('~~~\n# not_a_heading_\n~~~')).toBe(
      '# not_a_heading_',
    );
    expect(questUpdateOneLine('`a * b * c` and `_x_`')).toBe(
      'a * b * c and _x_',
    );
    // A longer fence holds a shorter one as text.
    expect(questUpdateOneLine('````\n```\ncode\n```\n````\nafter')).toBe(
      '``` code ``` after',
    );
  });

  it('drops the underscores and stars of emphasis, nested too', () => {
    expect(questUpdateOneLine('_italic_')).toBe('italic');
    expect(questUpdateOneLine('**bold _italic_**')).toBe('bold italic');
    expect(questUpdateOneLine('***both***')).toBe('both');
    expect(questUpdateOneLine('*a* and _b_ and __c__')).toBe('a and b and c');
    expect(questUpdateOneLine('**bold over\ntwo lines**')).toBe(
      'bold over two lines',
    );
  });

  it('keeps an underscore or star that marks nothing', () => {
    expect(questUpdateOneLine('snake_case_name')).toBe('snake_case_name');
    expect(questUpdateOneLine('_see snake_case_name here_')).toBe(
      'see snake_case_name here',
    );
    expect(questUpdateOneLine('2 * 3 * 4 = 24')).toBe('2 * 3 * 4 = 24');
    expect(questUpdateOneLine('a \\*literal\\* star')).toBe('a *literal* star');
    expect(questUpdateOneLine('one * star and _ one underscore')).toBe(
      'one * star and _ one underscore',
    );
  });

  it('shows a link or a picture by its label', () => {
    expect(
      questUpdateOneLine(
        'See [the **plan**](https://example.com/plan-sentinel) and ![Board](https://example.com/board-sentinel.png)',
      ),
    ).toBe('See the plan and Board');
    expect(questUpdateOneLine('[not a link] (really)')).toBe(
      '[not a link] (really)',
    );
  });

  it('shows what the editor escaped as the typed characters', () => {
    expect(questUpdateOneLine('2 &gt; 1 &amp; 1 &lt; 2')).toBe('2 > 1 & 1 < 2');
    expect(questUpdateOneLine('Hello \\{name\\} and <div> {x}')).toBe(
      'Hello {name} and <div> {x}',
    );
    expect(questUpdateOneLine('1\\. First step')).toBe('First step');
  });

  it('reads only the start of a very long update', () => {
    const line = questUpdateOneLine(`**Start** ${'word '.repeat(5000)}`);
    expect(line.startsWith('Start word word')).toBe(true);
    expect(line.length).toBeLessThan(1100);
  });

  it('shows the same characters as the update card', () => {
    for (const text of [
      '```pnpm test``` passes now',
      '```\na * b * c\n```',
      '```\n3. retries\n```',
      '_italic_',
      '**bold _italic_**',
      '***both***',
      '*a* and _b_ in snake_case_name and __under__',
      '_see snake_case_name here_',
      '2 * 3 * 4 = 24',
      'Run ``a < ` b {x}`` then <c>',
      'Hello \\{name\\} and \\<div>',
      'Keep \\[QA\\] and 2 &gt; 1',
      '## Status\n\nRSVP form is **live**.\n\n3. Review\n4. Release',
      '> Agreed on the *call*\n\nSee [the plan](https://example.com/plan-sentinel).',
      '![Board screenshot](https://example.com/board-sentinel.png)',
      'Done today:\nfixed the form',
    ]) {
      expect(questUpdateOneLine(text), text).toBe(cardText(text));
    }
  });
});
