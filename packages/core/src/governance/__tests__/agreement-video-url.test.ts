import { describe, expect, it } from 'vitest';
import {
  isSupportedAgreementVideoUrl,
  schemaCreateAgreementFiles,
} from '../validation';
import {
  agreementHasMediaToUpload,
  agreementMediaUpdate,
} from '../agreement-media-upload';

describe('agreement video url', () => {
  it('keeps a video link on the file payload', () => {
    const parsed = schemaCreateAgreementFiles.parse({
      videoUrl: '  https://youtu.be/abc123XYZ_0  ',
    });
    expect(parsed.videoUrl).toBe('https://youtu.be/abc123XYZ_0');
    expect(agreementHasMediaToUpload(parsed)).toBe(true);
    expect(agreementMediaUpdate({ videoUrl: parsed.videoUrl })).toEqual({
      attachments: undefined,
      leadImage: undefined,
      videoUrl: 'https://youtu.be/abc123XYZ_0',
    });
  });

  it('rejects a video link that is not http', () => {
    const parsed = schemaCreateAgreementFiles.safeParse({
      videoUrl: 'youtu.be/abc123XYZ_0',
    });
    expect(parsed.success).toBe(false);
  });

  it('rejects a page that is not a video', () => {
    expect(
      schemaCreateAgreementFiles.safeParse({
        videoUrl: 'https://example.com/notes',
      }).success,
    ).toBe(false);
    expect(isSupportedAgreementVideoUrl('https://youtube.com')).toBe(false);
    expect(
      isSupportedAgreementVideoUrl('https://cdn.example/clip.mp4.html'),
    ).toBe(false);
  });

  it('accepts YouTube, Vimeo, a direct file, and an empty field', () => {
    expect(isSupportedAgreementVideoUrl('')).toBe(true);
    expect(
      isSupportedAgreementVideoUrl('https://www.youtube.com/watch?v=abc123'),
    ).toBe(true);
    expect(isSupportedAgreementVideoUrl('https://vimeo.com/123456789')).toBe(
      true,
    );
    expect(
      isSupportedAgreementVideoUrl(
        'https://player.vimeo.com/video/123456789?h=abcdef',
      ),
    ).toBe(true);
    expect(
      isSupportedAgreementVideoUrl('https://cdn.example/clip.mp4?download=1'),
    ).toBe(true);
  });

  it('treats a closed video control as no media', () => {
    expect(agreementHasMediaToUpload({ videoUrl: '   ' })).toBe(false);
    expect(agreementMediaUpdate({ videoUrl: '' })).toEqual({
      attachments: undefined,
      leadImage: undefined,
    });
  });
});
