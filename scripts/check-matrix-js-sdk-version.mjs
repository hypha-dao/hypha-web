#!/usr/bin/env node
/**
 * Ensures matrix-js-sdk is exactly 43.0.0, both resolved and declared in each package.json.
 * Also fails if a package cannot resolve it, or if packages resolve different versions.
 * Run from repo root: node scripts/check-matrix-js-sdk-version.mjs (root `pnpm run lint` runs this first)
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const EXPECTED_VERSION = '43.0.0';
const PACKAGE_JSON_PATHS = [
  'apps/web/package.json',
  'packages/epics/package.json',
  'packages/core/package.json',
];
/** `matrix-js-sdk` is a direct dep of `apps/web` and workspace packages, not the root. */
const requireResolvers = PACKAGE_JSON_PATHS.map((path) => ({
  path,
  req: createRequire(join(root, path)),
}));

function readMatrixPackageJson() {
  const byVersion = new Map();
  const unresolved = [];
  for (const { path, req } of requireResolvers) {
    try {
      const entry = req.resolve('matrix-js-sdk');
      const installRoot = resolve(dirname(entry), '..');
      const pkg = JSON.parse(
        readFileSync(join(installRoot, 'package.json'), 'utf8'),
      );
      byVersion.set(pkg.version || 'unknown', installRoot);
    } catch {
      unresolved.push(path);
    }
  }
  if (unresolved.length > 0) {
    console.error(
      `check-matrix-js-sdk-version: matrix-js-sdk not found from:\n  ${unresolved.join(
        '\n  ',
      )}\nRun \`pnpm install\` from the repo root.`,
    );
    process.exit(1);
  }
  if (byVersion.size > 1) {
    const lines = [...byVersion.entries()].map(
      ([v, root]) => `  ${v} — ${root}`,
    );
    console.error(
      'check-matrix-js-sdk-version: multiple matrix-js-sdk versions resolved:\n' +
        lines.join('\n'),
    );
    process.exit(1);
  }
  const [version, installRoot] = [...byVersion.entries()][0];
  return { version, installRoot };
}

const pkg = readMatrixPackageJson();
const version = pkg.version || '';
const wrong = PACKAGE_JSON_PATHS.flatMap((path) => {
  const { dependencies } = JSON.parse(readFileSync(join(root, path), 'utf8'));
  const declared = dependencies?.['matrix-js-sdk'];
  return declared === EXPECTED_VERSION ? [] : [`${path}: ${declared}`];
});
if (version !== EXPECTED_VERSION) {
  wrong.push(`installed: ${version || 'unknown'}`);
}

if (wrong.length > 0) {
  console.error(
    `check-matrix-js-sdk-version: expected matrix-js-sdk exactly ${EXPECTED_VERSION}, got:\n  ${wrong.join(
      '\n  ',
    )}`,
  );
  console.error('See docs/requirements/voice-video-call-phase-0-runbook.md.');
  process.exit(1);
}

console.log(`check-matrix-js-sdk-version: OK (matrix-js-sdk@${version})`);
process.exit(0);
