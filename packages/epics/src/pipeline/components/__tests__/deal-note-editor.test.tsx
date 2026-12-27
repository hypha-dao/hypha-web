// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DealNoteEditor } from '../deal-note-editor';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

afterEach(cleanup);

describe('DealNoteEditor', () => {
  it('shows formatted notes and a formatting toolbar', async () => {
    render(
      <DealNoteEditor
        markdown={
          '## Quotes\n\n**Signed** [quote](https://example.com/quote-sentinel)'
        }
        onChange={vi.fn()}
      />,
    );
    const field = await screen.findByRole('textbox', { name: 'fields.notes' });
    expect(field.querySelector('h2')?.textContent).toBe('Quotes');
    expect(field.querySelector('strong')?.textContent).toBe('Signed');
    expect(field.querySelector('a')?.getAttribute('href')).toBe(
      'https://example.com/quote-sentinel',
    );
    expect(screen.getByRole('toolbar')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bold' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Link' })).toBeTruthy();
  });
});
