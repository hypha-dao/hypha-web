// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ChatMessageRichText,
  parseSimpleMatrixHtml,
} from '../parse-simple-matrix-html';

afterEach(() => {
  cleanup();
});

describe('parseSimpleMatrixHtml', () => {
  it('parses headings, lists, and underline', () => {
    const nodes = parseSimpleMatrixHtml(
      '<h2>Title</h2><ul><li>one</li><li><strong>two</strong></li></ul><ol><li>a</li></ol><u>under</u>',
    );
    expect(nodes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'heading', level: 2 }),
        expect.objectContaining({ type: 'ul' }),
        expect.objectContaining({ type: 'ol' }),
        expect.objectContaining({ type: 'underline' }),
      ]),
    );
  });

  it('keeps http(s) links and drops javascript, data, and vbscript hrefs', () => {
    const nodes = parseSimpleMatrixHtml(
      [
        '<a href="https://example.com/chat-sentinel">brief</a>',
        '<a href="javascript:alert(1)">nope</a>',
        '<a href="data:text/html,hi">data</a>',
        '<a href="vbscript:msgbox(1)">vb</a>',
      ].join(''),
    );
    const hrefs = nodes
      .filter(
        (node): node is Extract<(typeof nodes)[number], { type: 'a' }> =>
          node.type === 'a',
      )
      .map((node) => node.href);
    expect(hrefs).toEqual(['https://example.com/chat-sentinel']);
  });

  it('does not auto-link URL text inside a parsed anchor and still resolves mentions', () => {
    const { container, getByTestId } = render(
      <ChatMessageRichText
        html={
          '<a href="https://example.com/outer">https://example.com/outer @alice</a> see https://example.com/bare'
        }
        transformText={(fragment) => {
          const url = 'https://example.com/bare';
          if (!fragment.includes(url)) return fragment;
          const at = fragment.indexOf(url);
          return (
            <>
              {fragment.slice(0, at)}
              <a data-testid="auto-link" href={url}>
                {url}
              </a>
              {fragment.slice(at + url.length)}
            </>
          );
        }}
        transformAnchorText={(fragment) => {
          const mention = '@alice';
          const at = fragment.indexOf(mention);
          if (at === -1) return fragment;
          return (
            <>
              {fragment.slice(0, at)}
              <span data-testid="mention-in-anchor">{mention}</span>
              {fragment.slice(at + mention.length)}
            </>
          );
        }}
      />,
    );

    expect(container.querySelectorAll('a a')).toHaveLength(0);
    const outer = container.querySelector(
      'a[href="https://example.com/outer"]',
    );
    expect(outer).toBeTruthy();
    expect(outer?.querySelector('a')).toBeNull();
    expect(outer?.textContent).toContain('https://example.com/outer');
    expect(getByTestId('mention-in-anchor').textContent).toBe('@alice');
    expect(getByTestId('auto-link').getAttribute('href')).toBe(
      'https://example.com/bare',
    );
  });
});
