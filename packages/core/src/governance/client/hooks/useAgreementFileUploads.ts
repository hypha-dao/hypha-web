'use client';

import React from 'react';
import { z } from 'zod';
import { schemaCreateAgreementFiles } from '../../validation';
import { Attachment } from '../../types';
import { useAttachmentUpload, useImageUpload } from '../../../assets/client';
import { type AgreementUploadedFiles } from '../../agreement-media-upload';

export {
  agreementHasMediaToUpload,
  agreementMediaUpdate,
  type AgreementUploadedFiles,
} from '../../agreement-media-upload';

type Files = z.infer<typeof schemaCreateAgreementFiles>;

export type UseAgreementFileUploadsReturn = {
  isLoading: boolean;
  files: AgreementUploadedFiles | null;
  upload: (fileInput: Files, slug: string | null | undefined) => Promise<void>;
};

export const useAgreementFileUploads = (
  authToken?: string | null,
  onSuccess?: (
    uploadedFiles: AgreementUploadedFiles,
    slug?: string | null | undefined,
  ) => Promise<unknown> | void,
): UseAgreementFileUploadsReturn => {
  const [files, setFiles] = React.useState<AgreementUploadedFiles | null>(null);
  const uploadAttemptRef = React.useRef(0);

  const { upload: uploadImage, isUploading: isUploadingImage } = useImageUpload(
    { authorizationToken: authToken ?? undefined },
  );
  const { upload: uploadAttachment, isUploading: isUploadingAttachment } =
    useAttachmentUpload({ authorizationToken: authToken ?? undefined });

  const handleUpload = React.useCallback(
    async (fileInput: Files, slug: string | null | undefined) => {
      const attempt = ++uploadAttemptRef.current;
      const uploadedFiles: AgreementUploadedFiles = {};

      const uploadPromises = Object.entries(fileInput).map(
        async ([key, fileOrFiles]) => {
          if (!fileOrFiles) return;

          try {
            if (key === 'videoUrl' && typeof fileOrFiles === 'string') {
              const videoUrl = fileOrFiles.trim();
              if (videoUrl) uploadedFiles.videoUrl = videoUrl;
              return;
            }
            if (key === 'leadImage') {
              if (fileOrFiles instanceof File) {
                const result = await uploadImage([fileOrFiles]);
                if (!result?.[0]?.ufsUrl) {
                  throw new Error('Lead image upload did not return a URL');
                }
                uploadedFiles.leadImage = result[0].ufsUrl;
              } else if (typeof fileOrFiles === 'string') {
                uploadedFiles.leadImage = fileOrFiles;
              }
            } else if (key === 'attachments' && Array.isArray(fileOrFiles)) {
              const kept: (string | Attachment)[] = [];
              for (const item of fileOrFiles) {
                if (typeof item === 'string') {
                  kept.push(item);
                  continue;
                }
                if (
                  item &&
                  typeof item === 'object' &&
                  !(item instanceof File) &&
                  'url' in item
                ) {
                  kept.push({
                    name: item.name || '',
                    url: item.url,
                  });
                }
              }
              const fileArray = fileOrFiles.filter(
                (item) => item instanceof File,
              ) as File[];
              let uploaded: Attachment[] = [];
              if (fileArray.length > 0) {
                const result = await uploadAttachment(fileArray);
                if (
                  !result ||
                  result.length !== fileArray.length ||
                  result.some((item) => !item.ufsUrl)
                ) {
                  throw new Error(
                    'Attachment upload did not return a URL for every file',
                  );
                }
                uploaded = result.map((item) => ({
                  name: item.name,
                  url: item.ufsUrl,
                }));
              }
              if (kept.length > 0 || uploaded.length > 0) {
                uploadedFiles.attachments = [...kept, ...uploaded];
              }
            }
          } catch (error) {
            console.error(`Failed to upload file for ${key}:`, error);
            throw error;
          }
        },
      );

      await Promise.all(uploadPromises);
      if (attempt !== uploadAttemptRef.current) return;
      setFiles(uploadedFiles);
      await onSuccess?.(uploadedFiles, slug);
    },
    [uploadImage, uploadAttachment, onSuccess],
  );

  return {
    isLoading: isUploadingImage || isUploadingAttachment,
    files,
    upload: handleUpload,
  };
};
