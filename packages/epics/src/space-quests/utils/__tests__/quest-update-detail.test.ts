import { describe, expect, it } from 'vitest';
import {
  questUpdateDetailEntries,
  questUpdateDetailIsLong,
  questUpdateOneLine,
} from '../quest-update-detail';

describe('quest update detail', () => {
  it('shows text sections as before and after without escape slashes', () => {
    const entries = questUpdateDetailEntries({
      entity: 'quest',
      field: 'goal',
      action: 'updated',
      format: 'text',
      before: 'Keep \\[QA\\]',
      after: 'Ship \\[QA\\] now',
    });
    expect(entries).toEqual([
      {
        kind: 'text',
        label: 'Goal',
        before: 'Keep [QA]',
        after: 'Ship [QA] now',
      },
    ]);
  });

  it('shows small fields as a single before to after line', () => {
    expect(
      questUpdateDetailEntries({
        entity: 'quest',
        field: 'name',
        action: 'updated',
        before: 'Old title',
        after: 'New title',
      }),
    ).toEqual([
      {
        kind: 'short',
        label: 'Title',
        before: 'Old title',
        after: 'New title',
      },
    ]);
    expect(
      questUpdateDetailEntries({
        entity: 'milestone',
        field: 'milestones',
        action: 'updated',
        items: [
          {
            label: 'Milestone',
            format: 'short',
            action: 'added',
            before: null,
            after: 'Ship',
          },
          {
            label: 'Milestone',
            format: 'short',
            action: 'removed',
            before: 'Archive',
            after: null,
          },
          {
            label: 'Order',
            format: 'short',
            action: 'reordered',
            before: 'M1 Draft, M2 Review',
            after: 'M1 Review, M2 Draft',
          },
        ],
      }),
    ).toEqual([
      {
        kind: 'list',
        label: 'Milestones',
        rows: [
          { kind: 'added', text: 'Ship', label: 'Milestone' },
          { kind: 'removed', text: 'Archive', label: 'Milestone' },
        ],
      },
      {
        kind: 'short',
        label: 'Order',
        before: 'M1 Draft, M2 Review',
        after: 'M1 Review, M2 Draft',
      },
    ]);
  });

  it('diffs bullet lists instead of repeating both texts', () => {
    expect(
      questUpdateDetailEntries({
        entity: 'quest',
        field: 'scope',
        action: 'updated',
        format: 'text',
        before: 'In:\n- Keep\n- Ship\n\nOut:\n- Pause',
        after: 'In:\n- Keep\n- Launch\n\nOut:\n- Pause\n- Archive',
      }),
    ).toEqual([
      {
        kind: 'list',
        label: 'Scope',
        rows: [
          { kind: 'changed', before: 'Ship', after: 'Launch', label: 'In' },
          { kind: 'added', text: 'Archive', label: 'Out' },
        ],
      },
    ]);
  });

  it('falls back when an older update stored no change data', () => {
    expect(questUpdateDetailEntries(null)).toEqual([]);
    expect(
      questUpdateDetailEntries({
        entity: 'quest',
        field: 'scope',
        action: 'updated',
      }),
    ).toEqual([]);
    expect(
      questUpdateDetailEntries({
        entity: 'quest',
        field: 'goal',
        action: 'updated',
        before: 'Same',
        after: 'Same',
      }),
    ).toEqual([]);
  });

  it('marks long text for collapse', () => {
    const long = 'a'.repeat(241);
    const entries = questUpdateDetailEntries({
      entity: 'quest',
      field: 'successCriteria',
      action: 'updated',
      format: 'text',
      before: 'Short',
      after: long,
    });
    expect(questUpdateDetailIsLong(entries)).toBe(true);
  });
});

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

  it('keeps inline code that opens a line, and the words after it', () => {
    expect(questUpdateOneLine('```pnpm test``` passes now')).toBe(
      'pnpm test passes now',
    );
  });

  it('keeps fenced code as typed instead of reading it as Markdown', () => {
    expect(
      questUpdateOneLine(
        [
          'Ran:',
          '```ts',
          'a * b * c',
          '3. retries',
          '# comment',
          '> out.txt',
          '```',
          'then **done**.',
        ].join('\n'),
      ),
    ).toBe('Ran: a * b * c 3. retries # comment > out.txt then done.');
  });

  it('reads tilde fences like backtick fences', () => {
    expect(questUpdateOneLine('~~~\na * b * c\n# comment\n~~~\nafter')).toBe(
      'a * b * c # comment after',
    );
    // A fence is closed by its own character only.
    expect(questUpdateOneLine('~~~\n```\n3. retries\n~~~')).toBe(
      '``` 3. retries',
    );
  });

  it('closes a fence with a run at least as long as the one that opened it', () => {
    expect(
      questUpdateOneLine('````\n```\n# comment\n```\n`````\n**after**'),
    ).toBe('``` # comment ``` after');
  });

  it('reads an unclosed fence to the end', () => {
    expect(questUpdateOneLine('Before\n```\na * b * c\n**not bold**')).toBe(
      'Before a * b * c **not bold**',
    );
  });

  it('keeps inline code as typed while bold and links are flattened', () => {
    expect(
      questUpdateOneLine(
        'Run `a * b * c` in **bold** and see [the plan](https://example.com/plan-sentinel) for `[x](y)`',
      ),
    ).toBe('Run a * b * c in bold and see the plan for [x](y)');
    expect(questUpdateOneLine('**Export as `rsvps_*.csv`**')).toBe(
      'Export as rsvps_*.csv',
    );
  });

  it('ends a code span at a run of as many backticks as opened it', () => {
    expect(questUpdateOneLine('Use ``a ` b`` then *c*')).toBe(
      'Use a ` b then c',
    );
    // A run that nothing closes is not code.
    expect(questUpdateOneLine('One ` tick and **bold**')).toBe(
      'One ` tick and bold',
    );
  });

  it('drops the underscores of emphasis', () => {
    expect(questUpdateOneLine('_italic_')).toBe('italic');
    expect(questUpdateOneLine('An _italic phrase_ here.')).toBe(
      'An italic phrase here.',
    );
    expect(questUpdateOneLine('**bold _italic_**')).toBe('bold italic');
    expect(questUpdateOneLine('- _Done_ today (_twice_).')).toBe(
      'Done today (twice).',
    );
    // Doubled underscores were already read as marks.
    expect(questUpdateOneLine('__under__ and _italic_')).toBe(
      'under and italic',
    );
  });

  it('keeps an underscore inside a word', () => {
    expect(questUpdateOneLine('snake_case')).toBe('snake_case');
    expect(questUpdateOneLine('Renamed snake_case_name today')).toBe(
      'Renamed snake_case_name today',
    );
    expect(questUpdateOneLine('**bold snake_case_name**')).toBe(
      'bold snake_case_name',
    );
    expect(questUpdateOneLine('_see snake_case_name here_')).toBe(
      'see snake_case_name here',
    );
  });

  it('keeps an underscore that marks nothing', () => {
    expect(questUpdateOneLine('one _ alone and a_ b _c')).toBe(
      'one _ alone and a_ b _c',
    );
    // The editor escapes an underscore the author typed.
    expect(questUpdateOneLine('\\_typed\\_')).toBe('_typed_');
  });

  it('keeps underscores in code, inline and fenced', () => {
    expect(questUpdateOneLine('Set `_private_` in `snake_case` _now_')).toBe(
      'Set _private_ in snake_case now',
    );
    expect(questUpdateOneLine('_`__init__.py`_')).toBe('__init__.py');
    expect(
      questUpdateOneLine('```py\n_private_ = snake_case\n```\n_after_'),
    ).toBe('_private_ = snake_case after');
    expect(questUpdateOneLine('~~~\n_private_\n~~~')).toBe('_private_');
  });

  it('keeps a backslash that escapes nothing', () => {
    expect(questUpdateOneLine('Files are in C:\\new\\path')).toBe(
      'Files are in C:\\new\\path',
    );
    expect(
      questUpdateOneLine('**Saved** to C:\\temp\\1 and ends with \\'),
    ).toBe('Saved to C:\\temp\\1 and ends with \\');
  });

  it('still reads a backslash before Markdown punctuation as an escape', () => {
    expect(questUpdateOneLine('Keep \\[QA\\] in C:\\new\\path')).toBe(
      'Keep [QA] in C:\\new\\path',
    );
    expect(questUpdateOneLine('2 \\* 3 and \\_typed\\_ at 50\\%')).toBe(
      '2 * 3 and _typed_ at 50%',
    );
    // An escaped backslash is one backslash, and escapes nothing after it.
    expect(questUpdateOneLine('C:\\\\new and \\\\[QA]')).toBe(
      'C:\\new and \\[QA]',
    );
  });

  it('never mistakes typed text for the stand-in of a code span', () => {
    // The stand-in is a character the text does not use, around a number.
    expect(questUpdateOneLine('\uE0000\uE000 and `code`')).toBe(
      '\uE0000\uE000 and code',
    );
    expect(questUpdateOneLine('0 `a` 1 `b` \uE0011\uE001')).toBe(
      '0 a 1 b \uE0011\uE001',
    );
  });
});
