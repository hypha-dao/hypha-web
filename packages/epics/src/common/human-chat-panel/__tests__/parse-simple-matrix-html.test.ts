// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { parseSimpleMatrixHtml } from '../parse-simple-matrix-html';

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
});
