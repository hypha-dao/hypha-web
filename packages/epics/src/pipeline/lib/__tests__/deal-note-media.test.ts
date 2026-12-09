import { describe, expect, it } from 'vitest';
import { takeDroppedNoteFiles, videoUrlFromDropText } from '../deal-note-media';

describe('deal note media drops', () => {
  it('keeps images and documents apart and ignores a video file', () => {
    const incoming = [
      new File(['a'], 'roof.png', { type: 'image/png' }),
      new File(['b'], 'quote.pdf', { type: 'application/pdf' }),
      new File(['c'], 'clip.mp4', { type: 'video/mp4' }),
      new File([new Uint8Array(16 * 1024 * 1024 + 1)], 'huge.png', {
        type: 'image/png',
      }),
    ];
    expect(
      takeDroppedNoteFiles([], 0, incoming, 'image').map((file) => file.name),
    ).toEqual(['roof.png']);
    expect(
      takeDroppedNoteFiles([], 0, incoming, 'document').map(
        (file) => file.name,
      ),
    ).toEqual(['quote.pdf']);
  });

  it('reads a playable video link from dropped text', () => {
    expect(
      videoUrlFromDropText('https://youtu.be/dQw4w9WgXcQ\nhttps://example.com'),
    ).toBe('https://youtu.be/dQw4w9WgXcQ');
    expect(videoUrlFromDropText('https://example.com/not-a-video')).toBeNull();
  });
});
