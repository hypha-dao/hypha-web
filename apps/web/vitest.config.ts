import path from 'node:path';
import { mergeConfig } from 'vitest/config';
import { defineUnitConfig } from '@hypha-platform/config-vitest';

export default mergeConfig(defineUnitConfig(), {
  // Package tsconfig leaves JSX as `preserve`. Esbuild otherwise emits the
  // classic runtime (`React is not defined`) for widget tests and for shared
  // components mounted unmocked (as `packages/epics` sets it too).
  esbuild: { jsx: 'automatic' },
  // `@web/*` is the app's own path alias (tsconfig), so component tests can
  // import the modules the way the app does. `server-only` is stubbed so
  // tests can import modules that mark themselves server-only.
  resolve: {
    alias: {
      '@web': path.resolve(__dirname, 'src'),
      'server-only': path.resolve(__dirname, 'test/server-only-stub.ts'),
    },
  },
  // next-intl's ESM imports `next/navigation` without an extension, which
  // Node can not resolve when the package is loaded unprocessed.
  test: { server: { deps: { inline: ['next-intl'] } } },
});
