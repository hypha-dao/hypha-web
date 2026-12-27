'use client';

import React from 'react';
import { RichTextEditor } from '@hypha-platform/ui';
import { useTranslations } from 'next-intl';

type DealNoteEditorProps = {
  markdown: string;
  disabled?: boolean;
  onChange: (markdown: string) => void;
};

/** The one rich-text field for opportunity notes, wherever they are edited. */
export function DealNoteEditor({
  markdown,
  disabled = false,
  onChange,
}: DealNoteEditorProps) {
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

  return (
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
        onChange={onChange}
      />
    </div>
  );
}
