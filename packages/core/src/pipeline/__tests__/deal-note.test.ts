import { describe, expect, it } from 'vitest';
import {
  DEAL_NOTE_STORED_MAX,
  canonicalDealNote,
  packDealNote,
  unpackDealNote,
} from '../deal-note';
import { schemaUpdateDeal } from '../validation';

const file = {
  name: 'brief.pdf',
  url: 'https://cdn.example/brief.pdf',
};

describe('deal note storage', () => {
  it('leaves a plain note unchanged', () => {
    expect(unpackDealNote('See the brief')).toEqual({
      markdown: 'See the brief',
      attachments: [],
    });
    expect(packDealNote('See the brief', [])).toBe('See the brief');
    expect(canonicalDealNote('See the brief')).toBe('See the brief');
  });

  it('round-trips markdown and http(s) attachments inside the notes text', () => {
    const stored = packDealNote('**Solar** roof', [
      file,
      { name: 'skip', url: 'javascript:alert(1)' },
      { name: '', url: 'https://cdn.example/empty-name.pdf' },
    ]);
    expect(stored).toContain('**Solar** roof');
    expect(stored).not.toContain('javascript:');
    expect(unpackDealNote(stored)).toEqual({
      markdown: '**Solar** roof',
      attachments: [file],
    });
    expect(canonicalDealNote(stored)).toBe(stored);
  });

  it('keeps a note that merely mentions the trailer marker', () => {
    const prose =
      'Notes can mention <!-- hypha-deal-note-attachments in passing';
    expect(unpackDealNote(prose)).toEqual({
      markdown: prose,
      attachments: [],
    });
  });

  it('fits a note with attachments in the existing notes limit', () => {
    const stored = packDealNote('hello', [file]);
    expect(stored!.length).toBeLessThanOrEqual(DEAL_NOTE_STORED_MAX);
    expect(schemaUpdateDeal.safeParse({ notes: stored }).success).toBe(true);
    expect(
      schemaUpdateDeal.safeParse({
        notes: 'x'.repeat(DEAL_NOTE_STORED_MAX + 1),
      }).success,
    ).toBe(false);
  });
});
