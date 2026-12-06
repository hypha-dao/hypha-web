'use client';
import { Button } from '@hypha-platform/ui';
import { ExpandableToolbarSearch } from '../../common/expandable-toolbar-search';
import { useTranslations } from 'next-intl';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { cn } from '@hypha-platform/ui-utils';
import React from 'react';
import { useDebouncedCallback } from 'use-debounce';

import { readClientSearchParams } from '../read-client-search-params';
import {
  spaceToolbarInputClassName,
  spaceToolbarInputRootClassName,
} from './space-toolbar-styles';

type Suggestion = {
  title: string;
};

type SpaceSearchProps = {
  suggestions?: Suggestion[];
  value?: string;
  className?: string;
  placeholder?: string;
};

export const SpaceSearch = ({
  suggestions,
  value,
  className,
  placeholder,
}: SpaceSearchProps) => {
  const t = useTranslations('Network');
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { replace } = useRouter();

  const handleSearch = useDebouncedCallback((term: string) => {
    const params = readClientSearchParams(searchParams);
    if (term) {
      params.set('query', term);
    } else {
      params.delete('query');
    }
    replace(`${pathname}?${params.toString()}`);
  }, 300);

  React.useEffect(() => {
    return () => {
      handleSearch.cancel();
    };
  }, [handleSearch]);

  return (
    <div className={cn('flex min-w-0 flex-col gap-2', className)}>
      <ExpandableToolbarSearch
        placeholder={placeholder ?? t('findASpace')}
        ariaLabel={placeholder ?? t('findASpace')}
        defaultValue={value}
        onChange={handleSearch}
        desktopClassName="hidden min-w-0 sm:block"
        rootClassName={spaceToolbarInputRootClassName}
        inputClassName={spaceToolbarInputClassName}
      />
      {suggestions && (
        <div className="flex items-center justify-center w-full gap-2">
          {suggestions.map((suggestion) => (
            <Button
              key={suggestion.title}
              className="w-fit h-fit py-1"
              variant="outline"
              colorVariant="neutral"
            >
              {suggestion.title}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
};
