// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
        transformText={(fragment) => (
          <>
            {fragment.split(/(\s+)/).map((token, i) =>
              token === 'https://example.com/bare' ? (
                <a key={i} data-testid="auto-link" href={token}>
                  {token}
                </a>
              ) : (
                <React.Fragment key={i}>{token}</React.Fragment>
              ),
            )}
          </>
        )}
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

  it('turns a matrix.to user permalink into a mention, using the link text as the name', () => {
    const { getByTestId, container } = render(
      <ChatMessageRichText
        html='<a href="https://matrix.to/#/@prod_privy_did_privy_ada:hs">Marieke Post</a> please review'
        transformMentionLink={(matrixUserId, displayText) => (
          <span data-testid="mention-pill">
            {matrixUserId}:{displayText}
          </span>
        )}
      />,
    );

    expect(getByTestId('mention-pill').textContent).toBe(
      '@prod_privy_did_privy_ada:hs:Marieke Post',
    );
    expect(container.querySelector('a')).toBeNull();
  });

  it('turns a percent-encoded matrix.to user permalink into a mention', () => {
    const { getByTestId } = render(
      <ChatMessageRichText
        html='<a href="https://matrix.to/#/%40prod_privy_did_privy_ada%3Ahs">@Ada</a>'
        transformMentionLink={(matrixUserId, displayText) => (
          <span data-testid="mention-pill">
            {matrixUserId}:{displayText}
          </span>
        )}
      />,
    );

    expect(getByTestId('mention-pill').textContent).toBe(
      '@prod_privy_did_privy_ada:hs:@Ada',
    );
  });

  it('leaves a non-user matrix.to link as a normal anchor', () => {
    const { container, queryByTestId } = render(
      <ChatMessageRichText
        html='<a href="https://matrix.to/#/!room:hs">room</a>'
        transformMentionLink={() => <span data-testid="mention-pill" />}
      />,
    );

    expect(queryByTestId('mention-pill')).toBeNull();
    expect(
      container.querySelector('a[href="https://matrix.to/#/!room:hs"]'),
    ).toBeTruthy();
  });

  it('keeps a spoiler inside a mention link instead of turning it into a pill', () => {
    const transformMentionLink = vi.fn();
    const { getByRole, queryByTestId } = render(
      <ChatMessageRichText
        html='<a href="https://matrix.to/#/@alice:example.org"><strong><span data-mx-spoiler>hidden-label</span></strong></a>'
        transformMentionLink={transformMentionLink}
      />,
    );

    expect(transformMentionLink).not.toHaveBeenCalled();
    expect(queryByTestId('mention-pill')).toBeNull();
    const spoiler = getByRole('button');
    expect(spoiler.textContent).toBe('hidden-label');
    expect(spoiler.className).toContain('blur-sm');
    fireEvent.click(spoiler);
    expect(spoiler.className).not.toContain('blur-sm');
    expect(spoiler.textContent).toBe('hidden-label');
  });
});
