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
  ) => Promise<void> | void,
): UseAgreementFileUploadsReturn => {
  const [files, setFiles] = React.useState<AgreementUploadedFiles | null>(null);

  const { upload: uploadImage, isUploading: isUploadingImage } = useImageUpload(
    { authorizationToken: authToken ?? undefined },
  );
  const { upload: uploadAttachment, isUploading: isUploadingAttachment } =
    useAttachmentUpload({ authorizationToken: authToken ?? undefined });

  const handleUpload = React.useCallback(
    async (fileInput: Files, slug: string | null | undefined) => {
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
                if (result?.[0]?.ufsUrl) {
                  uploadedFiles.leadImage = result[0].ufsUrl;
                }
              } else if (typeof fileOrFiles === 'string') {
                uploadedFiles.leadImage = fileOrFiles;
              }
            } else if (key === 'attachments' && Array.isArray(fileOrFiles)) {
              const kept = fileOrFiles.flatMap((item) => {
                if (typeof item === 'string') return [item];
                if (
                  item &&
                  typeof item === 'object' &&
                  !(item instanceof File) &&
                  'url' in item
                ) {
                  return [
                    {
                      name: (item as { name?: string }).name || '',
                      url: (item as { url: string }).url,
                    },
                  ];
                }
                return [];
              }) as (string | Attachment)[];
              const fileArray = fileOrFiles.filter(
                (item) => item instanceof File,
              ) as File[];
              let uploaded: Attachment[] = [];
              if (fileArray.length > 0) {
                const result = await uploadAttachment(fileArray);
                if (result?.every((item) => item.ufsUrl)) {
                  uploaded = result.map((item) => ({
                    name: item.name,
                    url: item.ufsUrl,
                  }));
                }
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
      setFiles(uploadedFiles);
      onSuccess?.(uploadedFiles, slug);
    },
    [uploadImage, uploadAttachment, onSuccess],
  );

  return {
    isLoading: isUploadingImage || isUploadingAttachment,
    files,
    upload: handleUpload,
  };
};
