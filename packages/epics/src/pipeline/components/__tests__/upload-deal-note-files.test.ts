import { describe, expect, it } from 'vitest';
import {
  PartialDealNoteUploadError,
  uploadDealNoteFiles,
} from '../deal-note-composer';

describe('uploadDealNoteFiles', () => {
  it('keeps finished batches when a later batch fails', async () => {
    const files = Array.from(
      { length: 6 },
      (_, index) =>
        new File(['x'], `file-${index}.pdf`, { type: 'application/pdf' }),
    );
    let calls = 0;
    const error = await uploadDealNoteFiles(files, async (batch) => {
      calls += 1;
      if (calls === 2) throw new Error('upload failed');
      return batch.map((file) => ({
        name: file.name,
        ufsUrl: `https://files.example/${file.name}`,
      }));
    }).then(
      () => null,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(PartialDealNoteUploadError);
    expect(
      (error as PartialDealNoteUploadError).saved.map((file) => file.name),
    ).toEqual([
      'file-0.pdf',
      'file-1.pdf',
      'file-2.pdf',
      'file-3.pdf',
      'file-4.pdf',
    ]);
  });
});
