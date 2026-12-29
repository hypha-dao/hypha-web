// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
}));

vi.mock('@radix-ui/themes', () => ({
  ChevronDownIcon: () => null,
}));

vi.mock('../country-flag', () => ({
  CountryFlag: () => null,
}));

vi.mock('@hypha-platform/ui', () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <input {...props} />
  ),
  Popover: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  PopoverContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock('@hypha-platform/core/client', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@hypha-platform/core/client')
  >();
  return {
    ...actual,
    listPipelineCountries: () => [
      { code: 'AT', name: 'Austria', group: 'EEA' },
      { code: 'EU', name: 'European Union', group: 'EEA' },
      { code: 'GB', name: 'UK', group: 'Rest of Europe' },
      { code: 'UA', name: 'Ukraine', group: 'Rest of Europe' },
      { code: 'US', name: 'United States', group: 'Americas' },
    ],
    countryDisplayName: (code: string) => {
      const names: Record<string, string> = {
        AT: 'Austria',
        EU: 'European Union',
        GB: 'UK',
        UA: 'Ukraine',
        US: 'United States',
      };
      return names[code.toUpperCase()] ?? code;
    },
  };
});

import { CountrySelect } from '../country-select';

afterEach(() => {
  cleanup();
});

describe('CountrySelect', () => {
  it('lists GB and EU by display name, alphabetically', () => {
    render(<CountrySelect value={null} onChange={() => undefined} />);
    const names = screen
      .getAllByRole('button')
      .map((button) => button.textContent ?? '')
      .filter(
        (text) =>
          text.includes('Austria') ||
          text.includes('European Union') ||
          (text.includes('UK') && !text.includes('Ukraine')) ||
          text.includes('United States'),
      );
    expect(names.some((text) => text.includes('European Union'))).toBe(true);
    expect(names.some((text) => text.includes('UK'))).toBe(true);
    expect(names).toEqual(
      [...names].sort((a, b) =>
        a.localeCompare(b, 'en', { sensitivity: 'base' }),
      ),
    );
  });

  it('finds UK by label, code and aliases, and European Union by name or code', () => {
    render(<CountrySelect value={null} onChange={() => undefined} />);
    const search = screen.getByPlaceholderText('Search countries…');
    fireEvent.change(search, { target: { value: 'united kingdom' } });
    expect(screen.getByText('UK')).toBeTruthy();
    expect(screen.queryByText('Austria')).toBeNull();

    fireEvent.change(search, { target: { value: 'eu' } });
    expect(screen.getByText('European Union')).toBeTruthy();
    expect(screen.queryByText('UK')).toBeNull();
    expect(screen.queryByText('Austria')).toBeNull();

    fireEvent.change(search, { target: { value: 'UK' } });
    expect(screen.getByText('UK')).toBeTruthy();
    expect(screen.getByText('Ukraine')).toBeTruthy();
    expect(screen.queryByText('Austria')).toBeNull();

    fireEvent.change(search, { target: { value: 'britain' } });
    expect(screen.getByText('UK')).toBeTruthy();
    expect(screen.queryByText('Ukraine')).toBeNull();

    fireEvent.change(search, { target: { value: 'Great Britain' } });
    expect(screen.getByText('UK')).toBeTruthy();

    fireEvent.change(search, { target: { value: 'GB' } });
    expect(screen.getByText('UK')).toBeTruthy();
  });

  it('saves the GB and EU codes', () => {
    const onChange = vi.fn();
    render(<CountrySelect value={null} onChange={onChange} />);
    fireEvent.pointerDown(screen.getByText('UK'));
    expect(onChange).toHaveBeenCalledWith('GB');
    fireEvent.pointerDown(screen.getByText('European Union'));
    expect(onChange).toHaveBeenCalledWith('EU');
  });
});
