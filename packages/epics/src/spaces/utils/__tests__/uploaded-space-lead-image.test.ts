import { describe, expect, it } from 'vitest';
import { isUploadedSpaceLeadImage } from '../safe-image-url';

const PLACEHOLDER = '/placeholder/space-lead-image.webp';
const UPLOADED =
  'https://bovzk9ehhu.ufs.sh/f/6MiOwFUJuAcoLocalScaleCoverPhoto987654321';

describe('isUploadedSpaceLeadImage', () => {
  it('treats a stored cover URL as an upload', () => {
    expect(isUploadedSpaceLeadImage(UPLOADED, PLACEHOLDER)).toBe(true);
  });

  it('treats the shared placeholder as no upload', () => {
    expect(isUploadedSpaceLeadImage(PLACEHOLDER, PLACEHOLDER)).toBe(false);
    expect(isUploadedSpaceLeadImage('', PLACEHOLDER)).toBe(false);
    expect(isUploadedSpaceLeadImage(null, PLACEHOLDER)).toBe(false);
  });
});
