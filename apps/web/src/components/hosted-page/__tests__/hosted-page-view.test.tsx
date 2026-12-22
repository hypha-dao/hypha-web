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

  it('moves the focus with a link to a section', () => {
    Element.prototype.scrollIntoView = () => {};
    render(
      <HostedPageView
        shadowHtml='<a href="#more">More</a><section id="more"></section>'
        lang="en"
      >
        <p>Form</p>
      </HostedPageView>,
    );
    const root = document.querySelector('[data-hosted-page]')!.shadowRoot!;
    root.querySelector('a')!.click();
    expect(root.activeElement).toBe(root.getElementById('more'));
    expect(window.location.hash).toBe('#more');
  });
});
