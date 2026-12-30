import { describe, expect, it } from 'vitest';
import { connect, makeDeps } from './harness';

/**
 * AI apps read the published schemas with their own validators, in other languages than ours. A
 * `pattern` one of them cannot compile does not only break its tool: ChatGPT then lists no Hypha
 * tool at all (#3132). Keep a stricter check on the server with `.refine()`, which is not published.
 */
const NOT_PORTABLE: [string, RegExp][] = [
  ['Unicode property escape \\p{…}', /\\[pP]\{/],
  ['code point escape \\u{…}', /\\u\{/],
  ['named group (?<name>…)', /\(\?<(?![=!])|\\k</],
  ['set syntax of the v flag', /\\q\{|\[(?:\\.|[^\\\]])*(?:\[|&&|--)/],
];

const problemsOf = (pattern: string) =>
  NOT_PORTABLE.filter(([, syntax]) => syntax.test(pattern)).map(
    ([name]) => name,
  );

/** Every regex a JSON schema holds, wherever it is nested. */
function patternsIn(node: unknown): string[] {
  if (typeof node !== 'object' || node === null) return [];
  return Object.entries(node).flatMap(([key, value]) => [
    ...(key === 'pattern' && typeof value === 'string' ? [value] : []),
    ...(key === 'patternProperties' ? Object.keys(value as object) : []),
    ...patternsIn(value),
  ]);
}

describe('published schemas work in every AI app', () => {
  it('no pattern, in an input or output schema, is specific to one regex engine', async () => {
    // Writes on, so every tool the server can offer is checked.
    const { deps } = makeDeps({ writesEnabled: true });
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    const published = tools.flatMap((tool) =>
      patternsIn([tool.inputSchema, tool.outputSchema]).map((pattern) => ({
        tool: tool.name,
        pattern,
      })),
    );
    expect(published.length).toBeGreaterThan(0);
    expect(published.filter((p) => problemsOf(p.pattern).length > 0)).toEqual(
      [],
    );
  });

  it.each([
    '^[^\\s\\p{C}]+$',
    '\\P{L}',
    '\\u{1F600}',
    '(?<year>\\d{4})',
    '[\\p{L}--[a-z]]',
    '[[a-z]&&[^x]]',
  ])('recognises %s', (pattern) => {
    expect(problemsOf(pattern)).not.toEqual([]);
  });

  it.each([
    '^[A-Za-z0-9][A-Za-z0-9_-]*$',
    '^(?:a|b)(?=c)(?<=d)(?<!e)\\d{2,4}$',
    '^[\\[\\]-]+$',
  ])('accepts %s', (pattern) => {
    expect(problemsOf(pattern)).toEqual([]);
  });
});
