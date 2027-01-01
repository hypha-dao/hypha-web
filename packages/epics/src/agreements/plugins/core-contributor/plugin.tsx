'use client';

import { useFieldArray, useFormContext } from 'react-hook-form';
import { RecipientField } from '../components/common/recipient-field';
import { TokenPayoutFieldArray } from '../components/common/token-payout-field-array';
import {
  Button,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  Input,
  Label,
  RequirementMark,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Separator,
  Skeleton,
} from '@hypha-platform/ui';
import { Person } from '@hypha-platform/core/client';
import {
  CORE_CONTRIBUTOR_COMPENSATION_PERIODS,
  CORE_CONTRIBUTOR_DURATION_UNITS,
  CORE_CONTRIBUTOR_RESPONSIBILITY_MAX,
} from '@hypha-platform/core/client';
import { useTokens } from '../../../treasury';
import { useTranslations } from 'next-intl';
import { Cross2Icon, PlusIcon } from '@radix-ui/react-icons';
import { PercentIcon } from 'lucide-react';

/** Select item that clears the optional compensation period. */
const NO_COMPENSATION_PERIOD = '__none__';

export const CoreContributorPlugin = ({
  spaceSlug,
  members,
}: {
  spaceSlug: string;
  members: Person[];
}) => {
  const t = useTranslations('AgreementFlow');
  const { tokens, isLoading } = useTokens({ spaceSlug });
  const { control } = useFormContext();
  const { fields, append, remove } = useFieldArray({
    control,
    name: 'responsibilities',
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4" data-proposal-section="basics">
        <RecipientField
          members={members}
          defaultRecipientType="member"
          showTabs={false}
          label={t('plugins.coreContributor.member')}
        />
        <Separator />
        <FormField
          control={control}
          name="roleTitle"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-foreground">
                {t('plugins.coreContributor.roleTitle')}
                <RequirementMark />
              </FormLabel>
              <FormControl>
                <Input
                  {...field}
                  placeholder={t(
                    'plugins.coreContributor.roleTitlePlaceholder',
                  )}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField
            control={control}
            name="durationValue"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-foreground">
                  {t('plugins.coreContributor.duration')}
                  <RequirementMark />
                </FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    type="number"
                    min={1}
                    inputMode="numeric"
                    placeholder="1"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="durationUnit"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-foreground">
                  {t('plugins.coreContributor.durationUnit')}
                  <RequirementMark />
                </FormLabel>
                <Select onValueChange={field.onChange} value={field.value}>
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue
                        placeholder={t(
                          'plugins.coreContributor.durationUnitPlaceholder',
                        )}
                      />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {CORE_CONTRIBUTOR_DURATION_UNITS.map((unit) => (
                      <SelectItem key={unit} value={unit}>
                        {t(`plugins.coreContributor.durationUnits.${unit}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>
        <FormField
          control={control}
          name="timeCommitmentPercent"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-foreground">
                {t('plugins.coreContributor.timeCommitment')}
                <RequirementMark />
              </FormLabel>
              <FormControl>
                <Input
                  {...field}
                  value={field.value ?? ''}
                  // A text input with a numeric keypad: the browser has no
                  // rule of its own here, so only the form's error shows.
                  type="text"
                  inputMode="numeric"
                  placeholder={t(
                    'plugins.coreContributor.timeCommitmentPlaceholder',
                  )}
                  rightIcon={<PercentIcon size="14px" aria-hidden />}
                />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <p className="text-1 text-neutral-11">
          {t('plugins.coreContributor.timeCommitmentHint')}
        </p>
      </div>
      <div className="flex flex-col gap-4" data-proposal-section="payouts">
        <FormField
          control={control}
          name="compensationPeriod"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-foreground">
                {t('plugins.coreContributor.compensationPeriod')}
              </FormLabel>
              <Select
                // Cleared to an empty string, never undefined: the form
                // would show the value it was opened with again. The schema
                // reads the empty string as no period.
                onValueChange={(value) =>
                  field.onChange(value === NO_COMPENSATION_PERIOD ? '' : value)
                }
                value={field.value ?? ''}
              >
                <FormControl>
                  <SelectTrigger>
                    <SelectValue
                      placeholder={t(
                        'plugins.coreContributor.compensationPeriodPlaceholder',
                      )}
                    />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {/* Optional: choosing the placeholder clears the period. */}
                  <SelectItem value={NO_COMPENSATION_PERIOD}>
                    {t('plugins.coreContributor.compensationPeriodPlaceholder')}
                  </SelectItem>
                  {CORE_CONTRIBUTOR_COMPENSATION_PERIODS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {t(`plugins.coreContributor.periods.${value}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormMessage />
            </FormItem>
          )}
        />
        <p className="text-1 text-neutral-11">
          {t('plugins.coreContributor.compensationHint')}
        </p>
        <Skeleton loading={isLoading} width={'100%'} height={90}>
          <TokenPayoutFieldArray
            tokens={tokens}
            name="payouts"
            label={t('plugins.coreContributor.compensation')}
            markRequired={false}
          />
        </Skeleton>
      </div>
      <Separator />
      <div className="flex flex-col gap-3" data-proposal-section="basics">
        <Label className="text-foreground">
          {t('plugins.coreContributor.responsibilities')}
          <RequirementMark />
        </Label>
        {fields.map((field, index) => (
          <FormField
            key={field.id}
            control={control}
            name={`responsibilities.${index}.text`}
            render={({ field: itemField }) => (
              <FormItem>
                <div className="flex items-start gap-2">
                  <FormControl>
                    <Input
                      {...itemField}
                      aria-label={`${t(
                        'plugins.coreContributor.responsibilities',
                      )} ${index + 1}`}
                      placeholder={t(
                        'plugins.coreContributor.responsibilityPlaceholder',
                      )}
                    />
                  </FormControl>
                  {fields.length > 1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="shrink-0"
                      onClick={() => remove(index)}
                      aria-label={t(
                        'plugins.coreContributor.removeResponsibility',
                      )}
                    >
                      <Cross2Icon />
                    </Button>
                  ) : null}
                </div>
                <FormMessage />
              </FormItem>
            )}
          />
        ))}
        {fields.length < CORE_CONTRIBUTOR_RESPONSIBILITY_MAX ? (
          <Button
            type="button"
            variant="outline"
            className="w-fit"
            onClick={() => append({ text: '' })}
          >
            <PlusIcon className="mr-2" />
            {t('plugins.coreContributor.addResponsibility')}
          </Button>
        ) : null}
      </div>
    </div>
  );
};
