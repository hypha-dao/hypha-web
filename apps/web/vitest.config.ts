import path from 'node:path';
import { mergeConfig } from 'vitest/config';
import { defineUnitConfig } from '@hypha-platform/config-vitest';

export default mergeConfig(defineUnitConfig(), {
  // Package tsconfig leaves JSX as `preserve`. Esbuild otherwise emits the
  // classic runtime (`React is not defined`) for widget tests.
  esbuild: { jsx: 'automatic' },
  // `@web/*` is the app's own path alias (tsconfig), so component tests can
  // import the modules the way the app does.
  resolve: { alias: { '@web': path.resolve(__dirname, 'src') } },
});
