import { describe, expect, it } from 'vitest';
import {
  DEAL_NOTE_DOCUMENT_MAX,
  DEAL_NOTE_IMAGE_MAX,
  DEAL_NOTE_MARKDOWN_MAX,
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

const image = {
  name: 'roof.png',
  url: 'https://cdn.example/roof.png',
};

const media = {
  images: [image],
  documents: [file],
  videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
};

const emptyMedia = {
  images: [],
  documents: [],
  videoUrl: null,
};

describe('deal note storage', () => {
  it('leaves a plain note unchanged', () => {
    expect(unpackDealNote('See the brief')).toEqual({
      markdown: 'See the brief',
      ...emptyMedia,
    });
    expect(packDealNote('See the brief', emptyMedia)).toBe('See the brief');
    expect(canonicalDealNote('See the brief')).toBe('See the brief');
  });

  it('round-trips markdown, images, documents, and a video link', () => {
    const stored = packDealNote('**Solar** roof', {
      images: [
        image,
        { name: 'skip', url: 'javascript:alert(1)' },
        { name: '', url: 'https://cdn.example/empty.png' },
      ],
      documents: [file],
      videoUrl: 'javascript:alert(1)',
    });
    expect(stored).toContain('**Solar** roof');
    expect(stored).not.toContain('javascript:');
    expect(unpackDealNote(stored)).toEqual({
      markdown: '**Solar** roof',
      images: [image],
      documents: [file],
      videoUrl: null,
    });
    expect(canonicalDealNote(stored)).toBe(stored);
  });

  it('reads the earlier file-list trailer as documents', () => {
    const legacy = `Solar\n\n<!-- hypha-deal-note-attachments\n${JSON.stringify(
      [file],
    )}\n-->`;
    expect(unpackDealNote(legacy)).toEqual({
      markdown: 'Solar',
      images: [],
      documents: [file],
      videoUrl: null,
    });
    expect(canonicalDealNote(legacy)).toBe(
      packDealNote('Solar', {
        images: [],
        documents: [file],
        videoUrl: null,
      }),
    );
  });

  it('round-trips a file name that contains the trailer markers', () => {
    const name = 'report-->v2<!-- hypha-deal-note-attachments.pdf';
    const stored = packDealNote('See', {
      images: [],
      documents: [{ name, url: 'https://cdn.example/report.pdf' }],
      videoUrl: null,
    });
    const jsonLine = stored!.split('\n').find((line) => line.startsWith('{'));
    expect(jsonLine).not.toContain('<');
    expect(jsonLine).not.toContain('>');
    expect(unpackDealNote(stored).documents).toEqual([
      { name, url: 'https://cdn.example/report.pdf' },
    ]);
  });

  it('keeps a typed trailer when the note has no media', () => {
    const typed = 'note\n<!-- hypha-deal-note-attachments\n[]\n-->';
    const stored = packDealNote(typed, emptyMedia);
    expect(unpackDealNote(stored)).toEqual({
      markdown: typed,
      ...emptyMedia,
    });
  });

  it('keeps a note that merely mentions the trailer marker', () => {
    const prose =
      'Notes can mention <!-- hypha-deal-note-attachments in passing';
    expect(unpackDealNote(prose)).toEqual({
      markdown: prose,
      ...emptyMedia,
    });
  });

  it('fits a note with media in the existing notes limit', () => {
    const stored = packDealNote('hello', media);
    expect(stored!.length).toBeLessThanOrEqual(DEAL_NOTE_STORED_MAX);
    expect(schemaUpdateDeal.safeParse({ notes: stored }).success).toBe(true);
    expect(
      schemaUpdateDeal.safeParse({
        notes: 'x'.repeat(DEAL_NOTE_STORED_MAX + 1),
      }).success,
    ).toBe(false);
  });

  it('still fits when every stored character is escaped', () => {
    const name = '<'.repeat(255);
    const prefix = 'https://example.com/';
    const url = `${prefix}${'<'.repeat(2000 - prefix.length)}`;
    const file = { name, url };
    const stored = packDealNote('x'.repeat(DEAL_NOTE_MARKDOWN_MAX), {
      images: Array.from({ length: DEAL_NOTE_IMAGE_MAX }, () => file),
      documents: Array.from({ length: DEAL_NOTE_DOCUMENT_MAX }, () => file),
      videoUrl: url,
    });
    expect(stored).toBeTruthy();
    expect(stored!.length).toBeLessThanOrEqual(DEAL_NOTE_STORED_MAX);
    expect(schemaUpdateDeal.safeParse({ notes: stored }).success).toBe(true);
    expect(unpackDealNote(stored)).toMatchObject({
      markdown: 'x'.repeat(DEAL_NOTE_MARKDOWN_MAX),
      images: Array.from({ length: DEAL_NOTE_IMAGE_MAX }, () => file),
      documents: Array.from({ length: DEAL_NOTE_DOCUMENT_MAX }, () => file),
      videoUrl: url,
    });
  });
});
