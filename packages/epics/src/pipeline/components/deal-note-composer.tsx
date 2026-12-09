'use client';

import React from 'react';
import {
  DEAL_NOTE_ATTACHMENT_MAX,
  type DealNoteAttachment,
  useAttachmentUpload,
  useJwt,
} from '@hypha-platform/core/client';
import { AddAttachment, RichTextEditor } from '@hypha-platform/ui';
import { useTranslations } from 'next-intl';
import { dealNoteUrlTransform } from '../lib/deal-notes-markdown';

const NEW_FILE_MAX = 5;
const MAX_BYTES = 16 * 1024 * 1024;
const ACCEPT =
  'image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf';

type DealNoteComposerProps = {
  markdown: string;
  attachments: DealNoteAttachment[];
  files: File[];
  disabled?: boolean;
  onMarkdownChange: (markdown: string) => void;
  onAttachmentsChange: (attachments: DealNoteAttachment[]) => void;
  onFilesChange: (files: File[]) => void;
};

export function DealNoteComposer({
  markdown,
  attachments,
  files,
  disabled = false,
  onMarkdownChange,
  onAttachmentsChange,
  onFilesChange,
}: DealNoteComposerProps) {
  const t = useTranslations('Pipeline');
  const tAgreementFlow = useTranslations('AgreementFlow');
  const translateEditor = React.useCallback(
    (
      key: string,
      defaultValue: string | undefined,
      interpolations?: Record<string, string | number>,
    ) => {
      const translationKey = `createAgreementBaseFields.editor.${key}`;
      if (
        typeof tAgreementFlow.has !== 'function' ||
        !tAgreementFlow.has(translationKey)
      ) {
        return defaultValue ?? key;
      }
      return tAgreementFlow(translationKey, interpolations);
    },
    [tAgreementFlow],
  );
  const room = Math.max(0, DEAL_NOTE_ATTACHMENT_MAX - attachments.length);

  return (
    <div
      className="flex w-full min-w-0 flex-col gap-3"
      data-testid="deal-note-composer"
    >
      <div className="overflow-hidden rounded-none border border-border bg-background-2 shadow-none focus-within:border-foreground">
        <RichTextEditor
          editorRef={null}
          bordered={false}
          compactToolbar
          editable={!disabled}
          markdown={markdown}
          translation={translateEditor}
          placeholder={t('fields.notesPlaceholder')}
          aria-label={t('fields.notes')}
          onChange={onMarkdownChange}
        />
      </div>
      <AddAttachment
        label={tAgreementFlow('createAgreementBaseFields.addAttachmentLabel')}
        accept={ACCEPT}
        maxBytes={MAX_BYTES}
        maxFiles={Math.min(NEW_FILE_MAX, room)}
        value={[...attachments, ...files]}
        onChange={onFilesChange}
        onExistingAttachmentsChange={(existing) => {
          onAttachmentsChange(
            existing.flatMap((item) => {
              if (typeof item === 'string') return [];
              const url = dealNoteUrlTransform(item.url);
              const name = item.name?.trim();
              if (!url || !name) return [];
              return [{ name, url }];
            }),
          );
        }}
      />
    </div>
  );
}

export function DealNoteAttachmentList({
  attachments,
}: {
  attachments: DealNoteAttachment[];
}) {
  if (attachments.length === 0) return null;
  return (
    <ul
      className="m-0 flex list-none flex-col gap-1 p-0"
      data-testid="deal-description-attachments"
    >
      {attachments.map((file) => {
        const href = dealNoteUrlTransform(file.url);
        if (!href) return null;
        return (
          <li key={href} className="min-w-0">
            <a
              href={href}
              className="text-1 text-foreground underline decoration-foreground/30 underline-offset-[3px] hover:decoration-foreground"
              target="_blank"
              rel="noreferrer"
            >
              {file.name}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

export async function uploadDealNoteFiles(
  files: File[],
  upload: (files: File[]) => Promise<
    | Array<{
        name?: string | null;
        ufsUrl?: string | null;
        url?: string | null;
      } | null>
    | undefined
  >,
): Promise<DealNoteAttachment[]> {
  if (files.length === 0) return [];
  const result = await upload(files);
  if (!result || result.length !== files.length) {
    throw new Error('Attachment upload did not return every file.');
  }
  return result.map((item, index) => {
    const url = item?.ufsUrl?.trim() || item?.url?.trim() || '';
    const safe = dealNoteUrlTransform(url);
    if (!safe) {
      throw new Error('Attachment upload did not return a file URL.');
    }
    return {
      name: item?.name?.trim() || files[index]?.name || 'attachment',
      url: safe,
    };
  });
}

export function useDealNoteUpload() {
  const { jwt } = useJwt();
  const { upload, isUploading } = useAttachmentUpload({
    authorizationToken: jwt ?? undefined,
  });
  return { jwt, upload, isUploading };
}
