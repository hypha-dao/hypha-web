// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HostedPageView } from '../hosted-page-view';

afterEach(cleanup);

describe('HostedPageView', () => {
  it('shows the page in a shadow root and the form outside it, with a broken hash too', () => {
    window.history.replaceState(null, '', '/en/events/demo#50%');
    render(
      <HostedPageView shadowHtml="<h1>Page</h1><slot></slot>" lang="pt">
        <p>Form</p>
      </HostedPageView>,
    );
    const host = document.querySelector('[data-hosted-page]')!;
    expect(host.getAttribute('lang')).toBe('pt');
    expect(host.shadowRoot!.querySelector('h1')!.textContent).toBe('Page');
    expect(host.shadowRoot!.contains(screen.getByText('Form'))).toBe(false);
  });
});
