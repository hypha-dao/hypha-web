'use client';

import { DEFAULT_SPACE_AVATAR_IMAGE } from '@hypha-platform/core/client';
import { Checkbox, Combobox, Image, Label } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { useTranslations } from 'next-intl';
import React from 'react';

type SpaceId = number | null | undefined;

export interface ParentSpaceSelectorProps {
  options?: {
    value: string;
    label: string;
  }[];
  isLoading: boolean;
  isReadOnly?: boolean;
  parentSpaceId?: SpaceId;
  setParentSpaceId?: (parentId: SpaceId) => void;
  className?: string;
}

export const ParentSpaceSelector = ({
  options,
  isLoading,
  isReadOnly = false,
  parentSpaceId,
  setParentSpaceId,
  className,
}: ParentSpaceSelectorProps) => {
  const tSpaces = useTranslations('Spaces');
  const checkboxId = `checkbox-${crypto.randomUUID()}`;
  const [checked, setChecked] = React.useState(!parentSpaceId);
  const [dirty, setDirty] = React.useState(false);
  React.useEffect(() => {
    if (checked) {
      setParentSpaceId?.(null);
    } else {
      setParentSpaceId?.(-1);
    }
  }, [checked]);
  React.useEffect(() => {
    setChecked(!parentSpaceId);
  }, [parentSpaceId]);
  const parentSpaceIdString = React.useMemo(() => {
    return Number.isSafeInteger(parentSpaceId) ? `${parentSpaceId}` : '';
  }, [parentSpaceId]);
  return (
    <div className="flex flex-col gap-4">
      <div
        className={cn('flex flex-row items-center gap-1', className)}
        aria-disabled={isLoading}
      >
        <Label className="text-sm text-neutral-11">{tSpaces('linkedTo')}</Label>
        <span className="flex grow"></span>
        <span className="flex flex-row items-center gap-2">
          <Combobox
            options={options ?? []}
            initialValue={parentSpaceIdString}
            searchPlaceholder={tSpaces('search')}
            disabled={checked || isLoading || isReadOnly}
            onChange={(value: string) => {
              const parentId = Number.parseInt(value);
              setParentSpaceId?.(
                Number.isSafeInteger(parentId) ? parentId : null,
              );
            }}
            renderOption={(option) => (
              <>
                <Image
                  src={option.avatarUrl || DEFAULT_SPACE_AVATAR_IMAGE}
                  alt={option.label}
                  width={24}
                  height={24}
                  className="rounded-full"
                />
                <span>{option.label}</span>
              </>
            )}
            renderValue={(option) =>
              option ? (
                <div className="flex items-center gap-2 truncate">
                  <Image
                    src={option.avatarUrl || DEFAULT_SPACE_AVATAR_IMAGE}
                    alt={option.label}
                    width={24}
                    height={24}
                    className="rounded-full"
                  />
                  <span className="truncate">{option.label}</span>
                </div>
              ) : (
                ''
              )
            }
            allowEmptyChoice={checked}
          />
          <div className="flex items-center gap-2">
            <Checkbox
              id={checkboxId}
              checked={checked}
              disabled={isLoading || isReadOnly}
              onCheckedChange={(value) => {
                setChecked(value === true);
                setDirty(true);
              }}
            />
            <Label htmlFor={checkboxId} className="text-sm text-neutral-11">
              {tSpaces('rootSpace')}
            </Label>
          </div>
        </span>
      </div>
      {dirty && checked && (
        <span className="text-1 text-neutral-11">
          <span>{tSpaces('rootSpaceDescription')}</span>
        </span>
      )}
    </div>
  );
};
