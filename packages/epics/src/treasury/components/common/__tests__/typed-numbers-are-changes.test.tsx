// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { FormProvider, useForm, type UseFormReturn } from 'react-hook-form';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('@radix-ui/react-icons', () => ({ Cross2Icon: () => null }));
vi.mock('@hypha-platform/ui', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => (
    <>{children}</>
  );
  return {
    FormControl: Pass,
    FormItem: Pass,
    FormLabel: Pass,
    FormMessage: () => null,
    FormField: ({
      name,
      render: renderField,
    }: {
      name: string;
      render: (props: { field: { name: string } }) => React.ReactNode;
    }) => <>{renderField({ field: { name } })}</>,
    Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
      <input data-testid={props.name ?? 'input'} {...props} />
    ),
    RequirementMark: () => null,
    Switch: () => null,
    Combobox: () => null,
    Image: () => null,
    Badge: Pass,
    Button: Pass,
  };
});

import { MutualCreditSection } from '../mutual-credit-section';
import { TokenMaxSupplyField } from '../token-max-supply-field';

type Values = Record<string, unknown>;

let form!: UseFormReturn<Values>;

function Harness({
  values,
  children,
}: {
  values: Values;
  children: React.ReactNode;
}) {
  form = useForm<Values>({ defaultValues: values });
  // As the update form: it reads what changed when it publishes and when it saves a draft.
  void form.formState.dirtyFields;
  return <FormProvider {...form}>{children}</FormProvider>;
}

afterEach(cleanup);

// The update form sends, and a draft of it keeps, the settings the form marks as changed.
describe('a number the person types is a change', () => {
  it('the maximum supply', () => {
    render(
      <Harness values={{ maxSupply: 0, enableLimitedSupply: true }}>
        <TokenMaxSupplyField />
      </Harness>,
    );

    fireEvent.change(screen.getByTestId('maxSupply'), {
      target: { value: '1000' },
    });

    expect(form.getValues('maxSupply')).toBe(1000);
    expect(form.formState.dirtyFields).toMatchObject({ maxSupply: true });
  });

  it('the credit limit', () => {
    render(
      <Harness
        values={{
          defaultCreditLimit: undefined,
          creditWhitelistedSpaceIds: [],
        }}
      >
        <MutualCreditSection
          enableMutualCredit
          setEnableMutualCredit={() => undefined}
          spaces={[]}
          currentSpaceWeb3Id={7}
        />
      </Harness>,
    );

    const input = screen
      .getAllByRole('spinbutton')
      .find((element) => element.getAttribute('name') === 'defaultCreditLimit');
    if (!input) throw new Error('no credit limit input');
    fireEvent.change(input, { target: { value: '50' } });

    expect(form.getValues('defaultCreditLimit')).toBe(50);
    expect(form.formState.dirtyFields).toMatchObject({
      defaultCreditLimit: true,
    });
  });
});
