/**
 * A hosted page: a full HTML document with its own `<style>`, shown inside a shadow root so that its
 * styles and the app's never meet. The RSVP form goes at `<div data-hypha-rsvp></div>`, and the
 * organisers' export, if the page wants it, at `<div data-hypha-rsvp-export></div>`.
 *
 * In a shadow root there is no `<html>` or `<body>`, so rules for them would match nothing. The
 * document is written as any other page and this moves those rules: `:root` and `html` to the
 * shadow host, `body` to a wrapper that stands in for it.
 */

export const HOSTED_PAGE_SLOT = 'hypha-rsvp';
export const HOSTED_PAGE_EXPORT_SLOT = 'hypha-rsvp-export';
const BODY = 'hosted-page-body';

/** `:host` starts clean: without this the app's font, colour and line height are inherited. */
const RESET = `:host{all:initial;display:block}${BODY}{display:block}`;

const MARKER = /(<div\b[^>]*\bdata-hypha-rsvp(?![\w-])[^>]*>)\s*(<\/div>)/i;
const EXPORT_MARKER =
  /(<div\b[^>]*\bdata-hypha-rsvp-export(?![\w-])[^>]*>)\s*(<\/div>)/i;

function rootSelector(selector: string): string {
  return selector
    .replace(
      /(^|[\s>+~,(])(?::root|html(?![\w-]))((?:\[[^\]]*\]|[.#][\w-]+)*)/g,
      (_, before: string, own: string) =>
        `${before}${own ? `:host(${own})` : ':host'}`,
    )
    .replace(/(^|[\s>+~,(])body(?![\w-])/g, `$1${BODY}`);
}

/** Rewrites selectors only: never an at-rule, a declaration or a string in one. */
export function scopeHostedPageCss(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[{};])([^{};@]+)(?=\{)/g, (_, before: string, rule: string) =>
      before.concat(rootSelector(rule)),
    );
}

export type HostedPage = {
  /** The content of the shadow root. */
  shadowHtml: string;
  /** The page's own `<meta>` values: `description`, `robots`, `og:image` and any other. */
  meta: Record<string, string>;
};

function metaOf(document: string): Record<string, string> {
  const head = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(document)?.[1] ?? '';
  return Object.fromEntries(
    [...head.matchAll(/<meta\b[^>]*>/gi)].flatMap(([tag]) => {
      const name = /\b(?:name|property)="([^"]*)"/i.exec(tag)?.[1];
      const content = /\bcontent="([^"]*)"/i.exec(tag)?.[1];
      return name && content ? [[name, content.replace(/\s+/g, ' ')]] : [];
    }),
  );
}

export function prepareHostedPage(document: string): HostedPage {
  const styles = [...document.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
    .map((match) => match[1]!)
    .join('\n');
  const body = /<body\b[^>]*>([\s\S]*)<\/body>/i.exec(document)?.[1];
  if (!body) throw new Error('A hosted page needs a <body>');
  if (!MARKER.test(body)) {
    throw new Error('A hosted page needs a <div data-hypha-rsvp></div>');
  }
  const content = body
    .replace(MARKER, `$1<slot name="${HOSTED_PAGE_SLOT}"></slot>$2`)
    .replace(
      EXPORT_MARKER,
      `$1<slot name="${HOSTED_PAGE_EXPORT_SLOT}"></slot>$2`,
    );
  return {
    meta: metaOf(document),
    shadowHtml: `<style>${RESET}${scopeHostedPageCss(
      styles,
    )}</style><${BODY}>${content}</${BODY}>`,
  };
}
