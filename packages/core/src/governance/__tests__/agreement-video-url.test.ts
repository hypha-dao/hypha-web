import { describe, expect, it } from 'vitest';
import { schemaCreateAgreementFiles } from '../validation';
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

  it('treats a closed video control as no media', () => {
    expect(agreementHasMediaToUpload({ videoUrl: '   ' })).toBe(false);
    expect(agreementMediaUpdate({ videoUrl: '' })).toEqual({
      attachments: undefined,
      leadImage: undefined,
    });
  });
});
