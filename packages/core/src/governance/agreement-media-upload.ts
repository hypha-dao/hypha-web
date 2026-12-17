import type { Attachment } from './types';

export type AgreementUploadedFiles = {
  leadImage?: string;
  attachments?: (string | Attachment)[];
  videoUrl?: string;
};

export function agreementHasMediaToUpload(
  files:
    | {
        attachments?: readonly unknown[] | null;
        leadImage?: unknown;
        videoUrl?: string | null;
      }
    | null
    | undefined,
): boolean {
  return Boolean(
    files?.attachments?.length ||
      files?.leadImage ||
      (typeof files?.videoUrl === 'string' && files.videoUrl.trim()),
  );
}

const IMAGE_FILE = /\.(png|jpe?g|gif|webp|svg)$/i;

function fileStem(value: string) {
  return value.split(/[?#]/)[0] ?? '';
}

/** Upload hosts often drop the extension. The original file name still has it. */
function isImageMedia(url: string, name: string) {
  return IMAGE_FILE.test(fileStem(name)) || IMAGE_FILE.test(fileStem(url));
}

function attachmentMedia(item: unknown): { url: string; name: string } | null {
  if (typeof item === 'string') {
    const url = item.trim();
    if (!url) return null;
    return { url, name: url.split('/').pop() || '' };
  }
  if (!item || typeof item !== 'object' || !('url' in item)) return null;
  const url = String((item as { url?: unknown }).url ?? '').trim();
  if (!url) return null;
  const rawName = (item as { name?: unknown }).name;
  const name =
    typeof rawName === 'string' && rawName.trim()
      ? rawName.trim()
      : url.split('/').pop() || '';
  return { url, name };
}

function firstImageAttachmentUrl(
  items: readonly unknown[] | null | undefined,
): string | undefined {
  if (!items) return undefined;
  for (const item of items) {
    const media = attachmentMedia(item);
    if (media && isImageMedia(media.url, media.name)) return media.url;
  }
  return undefined;
}

export function agreementMediaUpdate(
  uploadedFiles: AgreementUploadedFiles | null | undefined,
): AgreementUploadedFiles {
  const explicit = uploadedFiles?.leadImage?.trim();
  return {
    attachments: uploadedFiles?.attachments,
    // The image picker stores new files on attachments and only writes
    // leadImage once a URL already exists. Cards read leadImage first, so
    // copy the first uploaded image across when the field is still empty.
    leadImage: explicit || firstImageAttachmentUrl(uploadedFiles?.attachments),
    ...(uploadedFiles?.videoUrl ? { videoUrl: uploadedFiles.videoUrl } : {}),
  };
}
