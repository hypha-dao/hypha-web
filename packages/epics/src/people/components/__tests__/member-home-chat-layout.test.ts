import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  resolve(__dirname, '../member-home-chat.tsx'),
  'utf8',
);

describe('MemberHomeChat layout', () => {
  it('clips the conversation column and stacks an opaque chip footer above it', () => {
    expect(source).toMatch(
      /className="flex min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden"/,
    );
    expect(source).toMatch(/relative z-20 shrink-0 bg-page-background/);
    expect(source).toContain("renderSuggestionChips('composer')");
  });
});
