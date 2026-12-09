// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { DealNotesBody } from '../deal-notes-body';

afterEach(() => {
  cleanup();
  delete (globalThis as { __dealNoteSentinel?: number }).__dealNoteSentinel;
});

describe('DealNotesBody', () => {
  it('does not execute MDX expressions or JSX and still renders http(s) links', () => {
    const { container, getByRole } = render(
      <DealNotesBody
        source={[
          "{(globalThis.__dealNoteSentinel = 1, '')}",
          '<script>globalThis.__dealNoteSentinel = 2</script>',
          '<DealNoteProbe />',
          'See https://example.com/notes-sentinel',
        ].join('\n\n')}
      />,
    );

    expect(
      (globalThis as { __dealNoteSentinel?: number }).__dealNoteSentinel,
    ).toBeUndefined();
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('dealnoteprobe')).toBeNull();
    expect(container.textContent).toContain(
      'globalThis.__dealNoteSentinel = 1',
    );
    expect(container.textContent).toMatch(/script/i);
    expect(container.textContent).toContain('DealNoteProbe');

    const link = getByRole('link', {
      name: 'https://example.com/notes-sentinel',
    });
    expect(link.getAttribute('href')).toBe(
      'https://example.com/notes-sentinel',
    );
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noreferrer');
  });

  it('renders emphasis and lists', () => {
    const { container, getByRole } = render(
      <DealNotesBody
        source={[
          'A **bold** and *italic* note.',
          '',
          '- first item',
          '- [brief](https://example.com/brief-sentinel)',
        ].join('\n')}
      />,
    );
    expect(container.querySelector('strong')?.textContent).toBe('bold');
    expect(container.querySelector('em')?.textContent).toBe('italic');
    expect(container.querySelectorAll('li')).toHaveLength(2);
    const link = getByRole('link', { name: 'brief' });
    expect(link.getAttribute('href')).toBe(
      'https://example.com/brief-sentinel',
    );
    expect(link.getAttribute('target')).toBe('_blank');
  });
});
