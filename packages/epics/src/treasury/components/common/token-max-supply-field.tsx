'use client';

import { useFormContext, useWatch } from 'react-hook-form';
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
  RequirementMark,
} from '@hypha-platform/ui';
import { cn, handleNumberChange } from '@hypha-platform/ui-utils';
import { useTranslations } from 'next-intl';

export function TokenMaxSupplyField() {
  const { setValue, control } = useFormContext();
  const tAgreementFlow = useTranslations('AgreementFlow');

  const maxSupply = useWatch({
    control,
    name: 'maxSupply',
    defaultValue: 0,
  });

  const enableLimitedSupply = useWatch({
    control,
    name: 'enableLimitedSupply',
    defaultValue: false,
  });

  const maxSupplyType = useWatch({
    control,
    name: 'maxSupplyType',
  });

  const isForeverImmutable =
    typeof maxSupplyType === 'object' &&
    maxSupplyType != null &&
    'value' in maxSupplyType &&
    (maxSupplyType as { value?: string }).value === 'immutable';

  // Marked as changed, like every other setting the person edits: the update form sends, and
  // a draft of it keeps, the settings that are marked.
  const handleMaxSupplyChange = handleNumberChange(
    (name: string, value: unknown) =>
      setValue(name, value, { shouldDirty: true }),
    'maxSupply',
  );

  return (
    <FormField
      control={control}
      name="maxSupply"
      render={({ field }) => (
        <FormItem>
          <div className="flex justify-between items-center">
            <div className="flex gap-1 w-full">
              <FormLabel className="text-2 text-neutral-11 whitespace-nowrap md:min-w-max items-center md:pt-1">
                {tAgreementFlow('plugins.issueNewToken.supply.maxSupplyLabel')}
              </FormLabel>
              {enableLimitedSupply && <RequirementMark className="text-2" />}
            </div>
            <FormControl>
              <Input
                type="number"
                readOnly={isForeverImmutable}
                aria-readonly={isForeverImmutable}
                title={
                  isForeverImmutable
                    ? tAgreementFlow(
                        'plugins.issueNewToken.supply.maxSupplyReadOnlyWhenImmutable',
                      )
                    : undefined
                }
                placeholder={tAgreementFlow(
                  'plugins.issueNewToken.supply.maxSupplyPlaceholder',
                )}
                value={maxSupply}
                onChange={handleMaxSupplyChange}
                name={field.name}
                onBlur={field.onBlur}
                ref={field.ref}
                className={cn(
                  isForeverImmutable &&
                    'cursor-not-allowed bg-neutral-2 text-neutral-11',
                )}
              />
            </FormControl>
          </div>
        </FormItem>
      )}
    />
  );
}
