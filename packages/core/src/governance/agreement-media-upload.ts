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

export function agreementMediaUpdate(
  uploadedFiles: AgreementUploadedFiles | null | undefined,
): AgreementUploadedFiles {
  return {
    attachments: uploadedFiles?.attachments,
    leadImage: uploadedFiles?.leadImage,
    ...(uploadedFiles?.videoUrl ? { videoUrl: uploadedFiles.videoUrl } : {}),
  };
}
