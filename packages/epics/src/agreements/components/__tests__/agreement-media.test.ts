import { describe, expect, it } from 'vitest';
import { splitAgreementAttachments } from '../agreement-media';

describe('splitAgreementAttachments', () => {
  it('keeps images and documents apart and skips files', () => {
    const file = new File(['x'], 'notes.pdf', { type: 'application/pdf' });
    const split = splitAgreementAttachments([
      { name: 'cover.png', url: 'https://cdn.example/cover.png' },
      'https://cdn.example/brief.pdf',
      { name: '', url: '   ' },
      file,
    ]);

    expect(split.images).toEqual([
      { name: 'cover.png', url: 'https://cdn.example/cover.png' },
    ]);
    expect(split.documents).toEqual([
      { name: 'brief.pdf', url: 'https://cdn.example/brief.pdf' },
    ]);
  });
});
