import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { UNGUARDED_ACTIONS } from './actions-session-guard.ratchet';

const REPO_ROOT = path.resolve(__dirname, '../../../../../..');
const CORE_SRC = 'packages/core/src/';
const GUARD = 'requireSignedInPerson';

function isExported(statement: ts.Statement): boolean {
  return (
    ts.canHaveModifiers(statement) &&
    (ts.getModifiers(statement) ?? []).some(
      (m) => m.kind === ts.SyntaxKind.ExportKeyword,
    )
  );
}

/** True when the body's first statement is `await requireSignedInPerson(...)`. */
function startsWithGuard(body: ts.ConciseBody | undefined): boolean {
  if (!body || !ts.isBlock(body)) return false;
  const first = body.statements[0];
  return (
    first !== undefined &&
    ts.isExpressionStatement(first) &&
    ts.isAwaitExpression(first.expression) &&
    ts.isCallExpression(first.expression.expression) &&
    first.expression.expression.expression.getText() === GUARD
  );
}

/** Exported functions of a `'use server'` actions module that do not start with the guard. */
function unguardedActions(file: string, source: string): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const isServerModule = sf.statements.some(
    (s) =>
      ts.isExpressionStatement(s) &&
      ts.isStringLiteral(s.expression) &&
      s.expression.text === 'use server',
  );
  if (!isServerModule) return [];

  const offences: string[] = [];
  const check = (name: string, body: ts.ConciseBody | undefined) => {
    if (!startsWithGuard(body)) offences.push(name);
  };

  // Local functions by name, so `export { name }` can be resolved to its body.
  const localFunctions = new Map<string, ts.ConciseBody | undefined>();
  for (const statement of sf.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      localFunctions.set(statement.name.text, statement.body);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        const init = declaration.initializer;
        if (
          ts.isIdentifier(declaration.name) &&
          init &&
          (ts.isArrowFunction(init) || ts.isFunctionExpression(init))
        ) {
          localFunctions.set(declaration.name.text, init.body);
        }
      }
    }
  }

  const reported = new Set<string>();
  const report = (name: string, body: ts.ConciseBody | undefined) => {
    if (reported.has(name)) return;
    reported.add(name);
    check(name, body);
  };

  for (const statement of sf.statements) {
    if (ts.isExportDeclaration(statement)) {
      // `export { a, b as c }` (no `from`): the local function behind each name.
      if (statement.moduleSpecifier || statement.isTypeOnly) continue;
      if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        for (const specifier of statement.exportClause.elements) {
          if (specifier.isTypeOnly) continue;
          const local = (specifier.propertyName ?? specifier.name).text;
          if (localFunctions.has(local)) {
            report(local, localFunctions.get(local));
          }
        }
      }
      continue;
    }
    if (!isExported(statement)) continue;
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      report(statement.name.text, statement.body);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          const name = declaration.name.text;
          if (localFunctions.has(name)) report(name, localFunctions.get(name));
        }
      }
    }
  }
  return offences;
}

function currentUnguarded(): string[] {
  const files = execFileSync(
    'git',
    [
      'ls-files',
      '--cached',
      '--others',
      '--exclude-standard',
      `${CORE_SRC}**/server/actions.ts`,
    ],
    { cwd: REPO_ROOT, encoding: 'utf8' },
  )
    .split('\n')
    .filter(Boolean);
  return files
    .flatMap((file) =>
      unguardedActions(
        file,
        readFileSync(path.join(REPO_ROOT, file), 'utf8'),
      ).map((name) => `${file.slice(CORE_SRC.length)}::${name}`),
    )
    .sort();
}

describe('write actions resolve the signed-in person', () => {
  it('no new action skips the guard; an action that gained it must leave the list', () => {
    const current = currentUnguarded();
    const listed = new Set(UNGUARDED_ACTIONS);
    const added = current.filter((entry) => !listed.has(entry));
    const gone = [...listed].filter((entry) => !current.includes(entry));
    expect(
      { added, gone },
      `Start the action with \`await ${GUARD}(authToken, { db })\`; ` +
        'remove actions that now call it from actions-session-guard.ratchet.ts.',
    ).toEqual({ added: [], gone: [] });
  });

  it('recognises the guard only as the first statement', () => {
    const file = 'x/server/actions.ts';
    const guarded = `'use server';
export async function a(t?: string) {
  await ${GUARD}(t, { db });
  return 1;
}`;
    const late = `'use server';
export async function b(t?: string) {
  const x = 1;
  await ${GUARD}(t, { db });
  return x;
}`;
    const bare = `'use server';
export async function c(t?: string) {
  if (!t) throw new Error('no');
  return 1;
}`;
    const helper = `'use server';
async function internal() { return 1; }
export async function d(t?: string) {
  await ${GUARD}(t, { db });
}`;
    const notServer = `export async function e() { return 1; }`;
    const exportList = `'use server';
async function guardedWrite(t?: string) {
  await ${GUARD}(t, { db });
}
async function newWrite() { return 1; }
async function hidden() { return 1; }
const arrowWrite = async () => 1;
export { guardedWrite, newWrite, arrowWrite as renamed };`;
    const exportListFrom = `'use server';
export { thing } from './other';
export type { Shape };`;
    const arrows = `'use server';
export const f = async (t?: string) => {
  await ${GUARD}(t, { db });
};
export const g = async () => {
  return 1;
};
export const h = async () => 1;
export const notAFunction = 1;`;
    expect(unguardedActions(file, guarded)).toEqual([]);
    expect(unguardedActions(file, late)).toEqual(['b']);
    expect(unguardedActions(file, bare)).toEqual(['c']);
    expect(unguardedActions(file, helper)).toEqual([]);
    expect(unguardedActions(file, notServer)).toEqual([]);
    expect(unguardedActions(file, exportList)).toEqual([
      'newWrite',
      'arrowWrite',
    ]);
    expect(unguardedActions(file, exportListFrom)).toEqual([]);
    expect(unguardedActions(file, arrows)).toEqual(['g', 'h']);
  });
});
