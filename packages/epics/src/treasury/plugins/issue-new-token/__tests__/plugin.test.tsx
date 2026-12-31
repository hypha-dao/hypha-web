// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import React from 'react';
import { FormProvider, useForm, type UseFormReturn } from 'react-hook-form';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@hypha-platform/ui', () => ({ Separator: () => null }));
vi.mock('../../../components/common/decay-settings-field', () => ({
  DecaySettingsField: () => <div data-testid="decay-fields" />,
}));
// The sections themselves are stood in for: what is under test is when the plugin shows
// them and what it does to the form's values.
vi.mock('../../../components', () => ({
  GeneralTokenSettings: () => null,
  AdvancedSettingsToggle: ({
    showAdvancedSettings,
    setShowAdvancedSettings,
  }: {
    showAdvancedSettings: boolean;
    setShowAdvancedSettings: (value: boolean) => void;
  }) => (
    <button
      type="button"
      data-testid="advanced-toggle"
      data-on={String(showAdvancedSettings)}
      onClick={() => setShowAdvancedSettings(!showAdvancedSettings)}
    />
  ),
  AdvancedTokenSettings: () => <div data-testid="advanced-settings" />,
  DecaySettingsToggle: ({
    showDecaySettings,
  }: {
    showDecaySettings: boolean;
  }) => <div data-testid="decay-toggle" data-on={String(showDecaySettings)} />,
}));

import { IssueNewTokenPlugin } from '../plugin';

type Values = Record<string, unknown>;

/** The form's own defaults, as `IssueNewTokenForm` sets them. */
const FORM_DEFAULTS: Values = {
  title: '',
  description: '',
  name: '',
  symbol: '',
  iconUrl: undefined,
  type: undefined,
  capital: '',
  maxSupply: 0,
  decaySettings: { decayInterval: 2592000, decayPercentage: 1 },
  isVotingToken: false,
  transferable: true,
  enableAdvancedTransferControls: false,
  transferWhitelist: undefined,
  enableProposalAutoMinting: true,
  enableLimitedSupply: false,
  maxSupplyType: undefined,
  enableTokenPrice: false,
  referenceCurrency: undefined,
  tokenPrice: undefined,
  enableMutualCredit: false,
  defaultCreditLimit: undefined,
  creditWhitelistedSpaceIds: [],
  authorizedMinters: [],
};

const MINTER = '0x1522000000000000000000000000000000000105E'.slice(0, 42);

/** What QA saved: every advanced setting in use. A draft does not keep a picked icon file. */
const ADVANCED: Values = {
  enableLimitedSupply: true,
  maxSupply: 1000,
  maxSupplyType: { label: 'Updatable Over Time', value: 'updatable' },
  enableProposalAutoMinting: false,
  transferable: true,
  enableAdvancedTransferControls: true,
  transferWhitelist: {
    from: [{ type: 'member', address: '0x' + 'a'.repeat(40) }],
    to: [{ type: 'space', address: '0x' + 'b'.repeat(40) }],
  },
  enableTokenPrice: true,
  referenceCurrency: 'EUR',
  tokenPrice: 2,
  enableMutualCredit: true,
  defaultCreditLimit: 50,
  creditWhitelistedSpaceIds: [12],
  authorizedMinters: [MINTER],
};

const GENERAL: Values = {
  title: 'Issue the QA token',
  type: 'utility',
  name: 'Qatest Token',
  symbol: 'QAT',
  capital: 'financial',
};

let form!: UseFormReturn<Values>;

function Harness({ values }: { values: Values }) {
  form = useForm<Values>({ defaultValues: { ...FORM_DEFAULTS, ...values } });
  return (
    <FormProvider {...form}>
      <IssueNewTokenPlugin />
    </FormProvider>
  );
}

const open = (values: Values) => render(<Harness values={values} />);

const advancedValues = () =>
  Object.fromEntries(
    Object.keys(ADVANCED).map((name) => [name, form.getValues(name)]),
  );

afterEach(cleanup);

describe('IssueNewTokenPlugin, on a form that opens holding values (a resumed draft)', () => {
  it('keeps every advanced setting and shows the section, though the icon file is gone', () => {
    open({ ...GENERAL, ...ADVANCED });

    expect(advancedValues()).toEqual(ADVANCED);
    expect(screen.getByTestId('advanced-toggle').dataset.on).toBe('true');
    expect(screen.getByTestId('advanced-settings')).toBeTruthy();
  });

  it('keeps them where React mounts everything twice (strict mode)', () => {
    render(
      <React.StrictMode>
        <Harness values={{ ...GENERAL, ...ADVANCED }} />
      </React.StrictMode>,
    );

    expect(advancedValues()).toEqual(ADVANCED);
    expect(screen.getByTestId('advanced-settings')).toBeTruthy();
  });

  it('keeps an icon that is an uploaded address', () => {
    const iconUrl = 'https://files.example/qat.png';
    open({ ...GENERAL, ...ADVANCED, iconUrl });

    expect(form.getValues('iconUrl')).toBe(iconUrl);
    expect(advancedValues()).toEqual(ADVANCED);
    expect(screen.getByTestId('advanced-settings')).toBeTruthy();
  });

  it.each([
    ['a supply limit', { enableLimitedSupply: true, maxSupply: 1000 }],
    ['auto-minting off', { enableProposalAutoMinting: false }],
    ['not transferable', { transferable: false }],
    ['a price', { enableTokenPrice: true, tokenPrice: 2 }],
    ['mutual credit', { enableMutualCredit: true, defaultCreditLimit: 50 }],
    ['a minter', { authorizedMinters: [MINTER] }],
  ])('opens the section for %s alone', (_label, values) => {
    open({ ...GENERAL, ...values });

    expect(screen.getByTestId('advanced-settings')).toBeTruthy();
    for (const [name, value] of Object.entries(values)) {
      expect(form.getValues(name)).toEqual(value);
    }
  });

  it('a draft that uses no advanced setting opens as a new form does: no section until the general fields are filled', () => {
    open({ ...GENERAL });

    expect(screen.queryByTestId('advanced-toggle')).toBeNull();
    expect(screen.queryByTestId('advanced-settings')).toBeNull();
  });

  it('switching the section off still clears its settings, and it can be switched on again', () => {
    open({ ...GENERAL, ...ADVANCED });

    fireEvent.click(screen.getByTestId('advanced-toggle'));

    expect(screen.queryByTestId('advanced-settings')).toBeNull();
    expect(form.getValues('enableLimitedSupply')).toBe(false);
    expect(form.getValues('maxSupply')).toBe(0);
    expect(form.getValues('enableTokenPrice')).toBe(false);
    expect(form.getValues('tokenPrice')).toBeUndefined();
    expect(form.getValues('enableMutualCredit')).toBe(false);
    expect(form.getValues('authorizedMinters')).toEqual([]);
    expect(form.getValues('transferWhitelist')).toBeUndefined();
    // Still offered: the icon is missing, but the draft had the section in use.
    expect(screen.getByTestId('advanced-toggle').dataset.on).toBe('false');
  });

  it('once the general fields are complete the usual rule is back: emptying one closes and clears the section', () => {
    open({ ...GENERAL, ...ADVANCED });

    act(() => form.setValue('iconUrl', 'https://files.example/qat.png'));
    expect(screen.getByTestId('advanced-settings')).toBeTruthy();
    expect(advancedValues()).toEqual(ADVANCED);

    act(() => form.setValue('name', ''));
    expect(screen.queryByTestId('advanced-toggle')).toBeNull();
    expect(form.getValues('enableLimitedSupply')).toBe(false);
    expect(form.getValues('authorizedMinters')).toEqual([]);
  });

  it('choosing another token type clears the settings, as it does on a new form', () => {
    open({ ...GENERAL, ...ADVANCED });

    act(() => form.setValue('type', 'credits'));

    expect(screen.queryByTestId('advanced-settings')).toBeNull();
    expect(form.getValues('enableLimitedSupply')).toBe(false);
    expect(form.getValues('enableMutualCredit')).toBe(false);
    // The icon is still missing, and nothing is restored any more.
    expect(screen.queryByTestId('advanced-toggle')).toBeNull();
  });

  it('a voice token with its own decay opens with the decay settings shown', () => {
    const decaySettings = { decayInterval: 604800, decayPercentage: 5 };
    open({ ...GENERAL, type: 'voice', transferable: false, decaySettings });

    expect(screen.getByTestId('decay-toggle').dataset.on).toBe('true');
    expect(screen.getByTestId('decay-fields')).toBeTruthy();
    expect(form.getValues('decaySettings')).toEqual(decaySettings);
    // Nothing advanced is in use: a voice token is not transferable by default.
    expect(screen.getByTestId('advanced-toggle').dataset.on).toBe('false');
  });
});

describe('IssueNewTokenPlugin, on a new form', () => {
  it('starts with the section closed and the settings at their defaults', () => {
    open({});

    expect(screen.queryByTestId('advanced-toggle')).toBeNull();
    expect(form.getValues('enableLimitedSupply')).toBe(false);
    expect(form.getValues('enableProposalAutoMinting')).toBe(true);
    expect(form.getValues('authorizedMinters')).toEqual([]);
  });

  it('offers the section once the general fields are filled, closed', () => {
    open({ ...GENERAL, iconUrl: 'https://files.example/qat.png' });

    expect(screen.getByTestId('advanced-toggle').dataset.on).toBe('false');
    expect(screen.queryByTestId('advanced-settings')).toBeNull();
  });
});
