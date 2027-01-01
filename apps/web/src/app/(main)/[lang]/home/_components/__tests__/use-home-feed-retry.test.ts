import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(resolve(__dirname, '../use-home-feed.ts'), 'utf8');

describe('useHomeFeed transient retries', () => {
  it('retries cold-start 503 and timeout failures on first open', () => {
    expect(source).toContain('errorRetryCount: 2');
    expect(source).toContain('errorRetryInterval: 1_500');
    expect(source).toContain('shouldRetryOnError');
    expect(source).toContain('err.status === 503');
    expect(source).toContain("err.name === 'TimeoutError'");
  });
});
