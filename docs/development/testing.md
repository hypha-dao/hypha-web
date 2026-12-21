# Developer guide: tests

How tests are organized in this repo, how to run them, and what CI runs.

## Three kinds of tests

| Kind       | Runner     | Lives in                                        | Name                       | Run with                                     |
| ---------- | ---------- | ----------------------------------------------- | -------------------------- | -------------------------------------------- |
| Unit       | Vitest     | `src/**/__tests__/` next to the code under test | `*.test.ts` / `*.test.tsx` | `pnpm test` (CI, every PR)                   |
| End-to-end | Playwright | `apps/web-e2e/src/`                             | `*.spec.ts`                | `pnpm e2e` (local, needs the app on :3000)   |
| Contracts  | Hardhat    | `packages/storage-evm/test/`                    | `*.test.ts`                | `npx hardhat test` in `packages/storage-evm` |

`.spec.ts` is for Playwright only. A Vitest file is always `.test.ts(x)`.

## Unit tests (Vitest)

### Where they go

Put a test in a `__tests__/` folder next to the code it tests:

```
src/space/server/get-space-members-roster.ts
src/space/server/__tests__/get-space-members-roster.test.ts
```

Every `src/**/*.test.ts(x)` file in a package runs; there are no folder lists to update.

### Writing one

- Import the API from `vitest` (`import { describe, expect, it, vi } from 'vitest'`); globals are not enabled.
- Tests run in Node. A file that needs the DOM starts with `// @vitest-environment jsdom`.
- No network, no database, no browser: mock the client (`vi.mock`) or inject the dependency. A test that needs a real service belongs in the integration tier (below).
- Import the module under test at the top of the file, not inside a test. `vi.mock` is hoisted, so mocks still apply, and a slow import is not charged to the first test's timeout. If the import needs setup first, do it once in `beforeAll`.
- Timeout is 15 s per test. A test close to that is a smell: split it or speed it up.

### Deterministic tests

A unit test gives the same result on every run, on any machine, in any order. A test that fails on a change that does not touch its code blocks everyone's merges, so these rules apply to every new or edited test:

- **Fix the clock when the result depends on time.** If the code under test reads the current time (`new Date()`, `Date.now()`, an `asOf` or `createdAt` field), set it: `vi.useFakeTimers({ toFake: ['Date'] })` and `vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))` in `beforeEach`, and `vi.useRealTimers()` in `afterEach`. Faking only `Date` leaves `setTimeout` and promises real.
- **Use sentinel values that cannot occur by chance.** When a test checks that something is absent (an id, a secret, an address), give it a value that nothing else in the output can contain: `987_654_321`, `'secret-sentinel'`, not `99` or `'1'`. Searching serialized output for a short number also matches timestamps, amounts and other ids (#2788).
- **Check absence on the structure when you can.** Prefer asserting that a field is missing (`expect(item).not.toHaveProperty('personId')`) over searching `JSON.stringify(...)` for a value. Keep the text search as a second net, with a sentinel.
- **No real randomness, network or order dependence.** Mock `Math.random` or inject ids; mock clients (see above); each test sets up its own state, so it passes alone and in any order.
- **Test behavior, not source text.** Assert on what the code returns or renders, not on the text of its source file. A check that a source file contains an exact class string (`grid-cols-[1fr_auto_1fr]`) breaks on any refactor without catching a bug. Keep source-text checks for rules that only the source can show, such as a guard that no file imports a forbidden module.

When a test fails on a pull request that does not touch its code, do not re-run until it passes: find what makes it nondeterministic and fix that, in the same pull request or a linked issue.

### Integration tier

Tests that need a real external service are excluded from `pnpm test` and named by what they need:

| Suffix                     | Needs                      | Skips itself when                              |
| -------------------------- | -------------------------- | ---------------------------------------------- |
| `*.db.integration.test.ts` | a Postgres database        | `BRANCH_DB_URL` and `DEFAULT_DB_URL` are unset |
| `*.browser.test.ts(x)`     | a locally installed Chrome | Chrome is not found                            |

Run them with `pnpm test:integration` (root) or `pnpm --filter <package> test:integration`. Point database tests at a throwaway database, never production. CI does not run this tier.

Some database tests use their own variables, and a local Postgres needs a websocket proxy: see [the auth-server README](../../packages/auth-server/README.md#tests).

### Package setup

Each package with unit tests has:

- `"test": "vitest run"` in `package.json` (plus `"test:integration": "vitest run --config vitest.integration.config.ts"` if it has integration tests);
- `@hypha-platform/config-vitest` as a dev dependency;
- a `vitest.config.ts` built on the shared config, with package-specific settings only:

```ts
import { defineUnitConfig } from '@hypha-platform/config-vitest';

export default defineUnitConfig();
```

The shared config ([`config/vitest/base.js`](../../config/vitest/base.js)) sets the Node environment, the include and exclude patterns, the child-process pool and the timeout. Turbo picks up any package with a `test` script.

### Running

```bash
pnpm test                                   # every package (turbo, cached)
pnpm --filter @hypha-platform/core test     # one package
pnpm --filter @hypha-platform/core exec vitest run src/space/server/__tests__/get-space-members-roster.test.ts
```

## CI

The `unit-tests` job in `.github/workflows/deploy-preview.yml` runs `pnpm test` on every pull request and in the merge queue, in parallel with the other checks. It gets no secrets, so no test can reach a real database or chain. It is meant to be a required check in the `main` branch ruleset, so a failing unit test blocks the merge.

Not in CI yet: the integration tier, end-to-end tests and contract tests.
