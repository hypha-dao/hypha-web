import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { UserConfig } from 'vitest/config';

const root = path.dirname(fileURLToPath(import.meta.url));

/**
 * Worktrees often symlink `node_modules` to the main checkout. Workspace
 * package links inside that tree are relative (`../../../core`), so they
 * resolve to *main's* packages — not this worktree's. Alias every
 * `@hypha-platform/core` export to the sibling package so vitest sees
 * local source.
 */
function worktreeCoreAliases(): Record<string, string> {
  const coreRoot = path.join(root, '../core');
  const pkgPath = path.join(coreRoot, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    return {};
  }

  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
    exports?: Record<string, string>;
  };
  const aliases: Record<string, string> = {};
  for (const [exportPath, target] of Object.entries(pkg.exports ?? {})) {
    if (typeof target !== 'string') continue;
    const name =
      exportPath === '.'
        ? '@hypha-platform/core'
        : `@hypha-platform/core${exportPath.slice(1)}`;
    aliases[name] = path.join(coreRoot, target);
  }
  return aliases;
}

/**
 * Settings both epics configs need.
 *
 * Package tsconfig leaves JSX as `preserve`. Esbuild otherwise emits the
 * classic runtime, which breaks component tests that import TSX from here
 * or from `@hypha-platform/ui`.
 */
export const epicsVitestSettings: UserConfig = {
  esbuild: {
    jsx: 'automatic',
  },
  resolve: {
    alias: {
      'server-only': path.join(root, 'test/server-only-stub.ts'),
      ...worktreeCoreAliases(),
    },
  },
};
