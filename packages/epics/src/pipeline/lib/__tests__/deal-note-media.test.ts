import { describe, expect, it } from 'vitest';
import { takeDroppedNoteFiles, videoUrlFromDropText } from '../deal-note-media';

function fileOfSize(name: string, type: string, size: number) {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('deal note media drops', () => {
  it('keeps images and documents apart and ignores a video file', () => {
    const incoming = [
      new File(['a'], 'roof.png', { type: 'image/png' }),
      new File(['b'], 'quote.pdf', { type: 'application/pdf' }),
      new File(['c'], 'clip.mp4', { type: 'video/mp4' }),
      fileOfSize('huge.png', 'image/png', 1024 * 1024 * 1024 + 1),
    ];
    const images = takeDroppedNoteFiles([], 0, incoming, 'image');
    const documents = takeDroppedNoteFiles([], 0, incoming, 'document');
    expect(images.files.map((file) => file.name)).toEqual(['roof.png']);
    expect(images.tooLarge).toBe(true);
    expect(documents.files.map((file) => file.name)).toEqual(['quote.pdf']);
    expect(documents.tooLarge).toBe(false);
  });

  it('reads a playable video link from dropped text', () => {
    expect(
      videoUrlFromDropText('https://youtu.be/dQw4w9WgXcQ\nhttps://example.com'),
    ).toBe('https://youtu.be/dQw4w9WgXcQ');
    expect(videoUrlFromDropText('https://example.com/not-a-video')).toBeNull();
  });
});
