// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Person, Space } from '@hypha-platform/core/client';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('@hypha-platform/epics', () => ({
  useFilterSpacesListWithDiscoverability: ({
    spaces,
  }: {
    spaces: Space[];
  }) => ({
    filteredSpaces: spaces,
  }),
}));

type Option = { value: string; label: string };

// As the real one: it shows the option whose value is the value it is given, among the
// options of the open tab, and its placeholder when there is none.
vi.mock('@hypha-platform/ui', () => ({
  Image: () => null,
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input data-testid="wallet" {...props} />
  ),
  RequirementMark: () => null,
  Combobox: ({
    options,
    initialValue,
    placeholder,
    onChange,
  }: {
    options: Option[];
    initialValue?: string;
    placeholder?: string;
    onChange?: (value: string) => void;
  }) => (
    <div>
      <span data-testid="selected">
        {options.find((option) => option.value === initialValue)?.label ??
          placeholder}
      </span>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange?.(option.value)}
        >
          {`pick ${option.label}`}
        </button>
      ))}
    </div>
  ),
}));

vi.mock('@hypha-platform/ui/server', () => ({
  Tabs: ({
    value,
    onValueChange,
    children,
  }: {
    value: string;
    onValueChange: (value: string) => void;
    children: React.ReactNode;
  }) => (
    <div data-testid="tabs" data-value={value}>
      <button type="button" onClick={() => onValueChange('member')}>
        tab member
      </button>
      <button type="button" onClick={() => onValueChange('space')}>
        tab space
      </button>
      {children}
    </div>
  ),
  TabsList: () => null,
  TabsTrigger: () => null,
}));

import { Recipient, recipientTypeOfAddress } from '../recipient';

const GROK = '0x1111111111111111111111111111111111111111';
const ADA = '0x2222222222222222222222222222222222222222';
const GARDEN = '0x3333333333333333333333333333333333333333';
const STRANGER = '0x9999999999999999999999999999999999999999';

const members = [
  { id: 1, name: 'Grok', surname: 'Test', address: GROK },
  { id: 2, name: 'Ada', surname: 'Lovelace', address: ADA },
] as unknown as Person[];
const spaces = [
  { id: 10, title: 'Garden', address: GARDEN },
] as unknown as Space[];
const NONE: never[] = [];

const tab = () => screen.getByTestId('tabs').getAttribute('data-value');
const selected = () => screen.getByTestId('selected').textContent;
const wallet = () => (screen.getByTestId('wallet') as HTMLInputElement).value;

afterEach(cleanup);

describe('recipientTypeOfAddress', () => {
  it('tells a member’s address from a space’s', () => {
    expect(recipientTypeOfAddress(GROK, members, spaces)).toBe('member');
    expect(recipientTypeOfAddress(GARDEN, members, spaces)).toBe('space');
  });

  it('is null for an address of neither, and for none', () => {
    expect(recipientTypeOfAddress(STRANGER, members, spaces)).toBeNull();
    expect(recipientTypeOfAddress('', members, spaces)).toBeNull();
    expect(recipientTypeOfAddress(undefined, members, spaces)).toBeNull();
    expect(recipientTypeOfAddress(GROK, [], [])).toBeNull();
  });
});

describe('Recipient: an address that was restored (a saved draft, a resubmit)', () => {
  // The funding forms open on Space; the draft holds only the address.
  it('a member’s address opens under Member with that member selected', () => {
    render(
      <Recipient
        value={GROK}
        members={members}
        spaces={spaces}
        defaultRecipientType="space"
      />,
    );
    expect(tab()).toBe('member');
    expect(selected()).toBe('Grok Test');
    expect(wallet()).toBe(GROK);
  });

  it('a space’s address opens under Space with that space selected', () => {
    render(
      <Recipient
        value={GARDEN}
        members={members}
        spaces={spaces}
        defaultRecipientType="member"
      />,
    );
    expect(tab()).toBe('space');
    expect(selected()).toBe('Garden');
  });

  it('follows the address once the members arrive, when they load after the form', () => {
    const view = render(
      <Recipient
        value={GROK}
        members={NONE}
        spaces={NONE}
        defaultRecipientType="space"
      />,
    );
    expect(tab()).toBe('space');
    view.rerender(
      <Recipient
        value={GROK}
        members={members}
        spaces={spaces}
        defaultRecipientType="space"
      />,
    );
    expect(tab()).toBe('member');
    expect(selected()).toBe('Grok Test');
  });

  it('follows an address the form sets after it mounted', () => {
    const view = render(
      <Recipient
        value=""
        members={members}
        spaces={spaces}
        defaultRecipientType="space"
      />,
    );
    expect(tab()).toBe('space');
    view.rerender(
      <Recipient
        value={ADA}
        members={members}
        spaces={spaces}
        defaultRecipientType="space"
      />,
    );
    expect(tab()).toBe('member');
    expect(selected()).toBe('Ada Lovelace');
  });

  it('an address of neither keeps the form’s own tab and the address', () => {
    render(
      <Recipient
        value={STRANGER}
        members={members}
        spaces={spaces}
        defaultRecipientType="space"
      />,
    );
    expect(tab()).toBe('space');
    expect(wallet()).toBe(STRANGER);
  });

  it('an empty field opens on the form’s own tab', () => {
    render(
      <Recipient
        members={members}
        spaces={spaces}
        defaultRecipientType="space"
      />,
    );
    expect(tab()).toBe('space');
    expect(selected()).toBe('plugins.recipient.selectSpacePlaceholder');
  });
});

describe('Recipient: what the person picks is left alone', () => {
  function Field({ initial = '' }: { initial?: string }) {
    const [value, setValue] = React.useState(initial);
    return (
      <Recipient
        value={value}
        onChange={(recipient) => setValue(recipient.address ?? '')}
        members={members}
        spaces={spaces}
        defaultRecipientType="space"
      />
    );
  }

  it('a tab the person switches to stays, though the address is of the other kind', () => {
    render(<Field initial={GROK} />);
    expect(tab()).toBe('member');
    fireEvent.click(screen.getByText('tab space'));
    expect(tab()).toBe('space');
    // The member's address is still in the field until they pick a space.
    expect(wallet()).toBe(GROK);
    fireEvent.click(screen.getByText('pick Garden'));
    expect(tab()).toBe('space');
    expect(selected()).toBe('Garden');
    expect(wallet()).toBe(GARDEN);
  });

  it('picking a member on a new form keeps Member', () => {
    render(<Field />);
    fireEvent.click(screen.getByText('tab member'));
    fireEvent.click(screen.getByText('pick Ada Lovelace'));
    expect(tab()).toBe('member');
    expect(selected()).toBe('Ada Lovelace');
  });

  it('typing a member’s address under Space does not switch the tab', () => {
    render(<Field />);
    fireEvent.change(screen.getByTestId('wallet'), { target: { value: GROK } });
    expect(tab()).toBe('space');
    expect(wallet()).toBe(GROK);
  });

  it('a tab the form controls is never changed by the address', () => {
    const onRecipientTypeChange = vi.fn();
    render(
      <Recipient
        value={GROK}
        members={members}
        spaces={spaces}
        recipientType="space"
        onRecipientTypeChange={onRecipientTypeChange}
      />,
    );
    expect(tab()).toBe('space');
    expect(onRecipientTypeChange).not.toHaveBeenCalled();
  });
});
