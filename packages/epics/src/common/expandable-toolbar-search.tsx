'use client';

import { useTranslations } from 'next-intl';
import {
  ExpandableToolbarSearch as ToolbarSearch,
  type ExpandableToolbarSearchProps as ToolbarSearchProps,
} from '@hypha-platform/ui';

type ExpandableToolbarSearchProps = Omit<ToolbarSearchProps, 'closeLabel'> & {
  closeLabel?: string;
};

/**
 * Wider screens keep the search field.
 * On a phone it is a square icon. Tap it and the field grows across the
 * nearest positioned toolbar.
 */
export function ExpandableToolbarSearch({
  closeLabel,
  ...props
}: ExpandableToolbarSearchProps) {
  const tCommon = useTranslations('Common');
  return (
    <ToolbarSearch {...props} closeLabel={closeLabel ?? tCommon('close')} />
  );
}
