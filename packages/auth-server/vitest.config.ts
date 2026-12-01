import { defineUnitConfig } from '@hypha-platform/config-vitest';

export default defineUnitConfig({
  test: {
    fileParallelism: false,
    testTimeout: 30000,
    // Loaded through vitest so a test can replace the address lookup of its HTTPS transport
    // (client-icon.test.ts mocks `node:dns/promises`; no test resolves real hosts).
    server: { deps: { inline: ['@better-auth/cimd'] } },
  },
});
