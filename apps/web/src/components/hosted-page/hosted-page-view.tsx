'use client';

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { connectRsvpPage } from './connect-rsvp-page';
import {
  HOSTED_PAGE_EXPORT_SLOT,
  HOSTED_PAGE_SLOT,
} from './prepare-hosted-page';

const isServer = typeof window === 'undefined';

/** As it is when a mail program broke the link: `decodeURIComponent('50%')` throws. */
function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** A link to `#id` inside a shadow root: the browser only looks in the document. */
function followHashLinks(root: ShadowRoot, signal: AbortSignal) {
  const show = (hash: string) => {
    const id = decoded(hash.slice(1));
    const target = id ? root.getElementById(id) : null;
    if (!target) return false;
    target.scrollIntoView();
    // As the browser does: Tab goes on from here. A section cannot take the focus by itself.
    if (!target.hasAttribute('tabindex') && target.tabIndex < 0) {
      target.tabIndex = -1;
      target.style.outline = 'none';
    }
    target.focus({ preventScroll: true });
    return true;
  };
  root.addEventListener(
    'click',
    (event) => {
      const mouse = event as MouseEvent;
      if (mouse.metaKey || mouse.ctrlKey || mouse.shiftKey || mouse.altKey)
        return;
      const link = (event.target as Element).closest('a[href^="#"]');
      const hash = link?.getAttribute('href');
      if (!hash || !show(hash)) return;
      event.preventDefault();
      window.history.pushState(null, '', hash);
    },
    { signal },
  );
  if (window.location.hash) show(window.location.hash);
}

/**
 * Shows a prepared page in a shadow root, with `children` (the form) in the normal document, placed
 * at the page's marker by a slot. So the app's styles, React and Privy work on the form as anywhere.
 *
 * The server sends a declarative shadow root, so the page paints before any script. The browser
 * takes that `<template>` out of the document while parsing, which is why the client renders none.
 * After a client navigation, or in a browser without declarative shadow roots, the effect fills it.
 */
export function HostedPageView({
  shadowHtml,
  lang,
  children,
  organiserExport,
}: {
  shadowHtml: string;
  /** The language the page is written in. */
  lang: string;
  children: ReactNode;
  /** Shown only on a page with a marker for it. */
  organiserExport?: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = host.current!;
    let root = element.shadowRoot;
    if (!root) {
      root = element.attachShadow({ mode: 'open' });
      root.innerHTML = shadowHtml;
    }
    const listeners = new AbortController();
    followHashLinks(root, listeners.signal);
    connectRsvpPage(root, form.current!, listeners.signal);
    return () => listeners.abort();
  }, [shadowHtml]);

  return (
    <div ref={host} data-hosted-page="" lang={lang} key={shadowHtml}>
      {isServer ? (
        <template
          // React passes the attribute through; its types do not know it yet.
          {...{ shadowrootmode: 'open' }}
          dangerouslySetInnerHTML={{ __html: shadowHtml }}
        />
      ) : null}
      <div
        ref={form}
        slot={HOSTED_PAGE_SLOT}
        id="rsvp"
        data-hosted-page-form=""
      >
        {children}
      </div>
      {organiserExport ? (
        <div slot={HOSTED_PAGE_EXPORT_SLOT} data-hosted-page-export="">
          {organiserExport}
        </div>
      ) : null}
    </div>
  );
}
