// @vitest-environment jsdom
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CountryFlag } from '../country-flag';

function expectSvgFlag(container: HTMLElement, title: string) {
  const wrap = container.querySelector(`span[title="${title}"]`);
  expect(wrap).not.toBeNull();
  expect(wrap?.querySelector('svg')).not.toBeNull();
}

describe('CountryFlag', () => {
  it('renders the EU flag for the reserved EU code', () => {
    const { container } = render(
      <CountryFlag code="EU" title="European Union" />,
    );
    expectSvgFlag(container, 'European Union');
  });

  it('renders the GB flag for the United Kingdom', () => {
    const { container } = render(
      <CountryFlag code="GB" title="United Kingdom" />,
    );
    expectSvgFlag(container, 'United Kingdom');
  });
});
