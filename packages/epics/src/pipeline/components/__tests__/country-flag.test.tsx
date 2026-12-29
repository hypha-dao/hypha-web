// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CountryFlag } from '../country-flag';

describe('CountryFlag', () => {
  it('renders the EU flag for the reserved EU code', () => {
    const { container } = render(
      <CountryFlag code="EU" title="European Union" />,
    );
    expect(container.querySelector('svg, span')).toBeTruthy();
  });

  it('renders the GB flag for the United Kingdom', () => {
    const { container } = render(
      <CountryFlag code="GB" title="United Kingdom" />,
    );
    expect(container.querySelector('svg, span')).toBeTruthy();
  });
});
