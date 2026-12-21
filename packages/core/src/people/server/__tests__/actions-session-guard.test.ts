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

/**
 * True when the body's first statement is `await requireSignedInPerson(...)`, alone or kept in a
 * single constant.
 */
function startsWithGuard(body: ts.ConciseBody | undefined): boolean {
  if (!body || !ts.isBlock(body)) return false;
  const first = body.statements[0];
  if (first === undefined) return false;
  let expression: ts.Expression | undefined;
  if (ts.isExpressionStatement(first)) {
    expression = first.expression;
  } else if (
    ts.isVariableStatement(first) &&
    first.declarationList.declarations.length === 1
  ) {
    expression = first.declarationList.declarations[0]!.initializer;
  }
  return (
    expression !== undefined &&
    ts.isAwaitExpression(expression) &&
    ts.isCallExpression(expression.expression) &&
    expression.expression.expression.getText() === GUARD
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

  // Every exported value counts. One that cannot be traced to a local function body (a
  // re-export, a wrapped function, a literal) is reported as unguarded: fail closed.
  const functionBodies = new Map<string, ts.ConciseBody | undefined>();
  const initializers = new Map<string, ts.Expression | undefined>();
  for (const statement of sf.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name) {
      functionBodies.set(statement.name.text, statement.body);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          initializers.set(declaration.name.text, declaration.initializer);
        }
      }
    }
  }

  /** The function body behind an expression, following aliases; undefined when unknown. */
  const bodyOf = (
    expression: ts.Expression | undefined,
    seen = new Set<string>(),
  ): ts.ConciseBody | undefined => {
    if (!expression) return undefined;
    if (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)) {
      return expression.body;
    }
    if (ts.isIdentifier(expression)) return bodyOfName(expression.text, seen);
    return undefined;
  };
  const bodyOfName = (
    name: string,
    seen = new Set<string>(),
  ): ts.ConciseBody | undefined => {
    if (seen.has(name)) return undefined;
    seen.add(name);
    if (functionBodies.has(name)) return functionBodies.get(name);
    return bodyOf(initializers.get(name), seen);
  };

  const reported = new Set<string>();
  const report = (name: string, body: ts.ConciseBody | undefined) => {
    if (reported.has(name)) return;
    reported.add(name);
    check(name, body);
  };

  for (const statement of sf.statements) {
    if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) continue;
      const clause = statement.exportClause;
      if (!clause) {
        report('*', undefined); // `export * from '...'`
      } else if (ts.isNamespaceExport(clause)) {
        report(clause.name.text, undefined); // `export * as ns from '...'`
      } else {
        for (const specifier of clause.elements) {
          if (specifier.isTypeOnly) continue;
          const local = (specifier.propertyName ?? specifier.name).text;
          // Re-exported from another module: its body cannot be checked here.
          const body = statement.moduleSpecifier
            ? undefined
            : bodyOfName(local);
          report(specifier.name.text, body);
        }
      }
      continue;
    }
    if (ts.isExportAssignment(statement)) {
      report('default', bodyOf(statement.expression)); // `export default x`
      continue;
    }
    if (!isExported(statement)) continue;
    if (ts.isFunctionDeclaration(statement)) {
      const isDefault = (ts.getModifiers(statement) ?? []).some(
        (m) => m.kind === ts.SyntaxKind.DefaultKeyword,
      );
      report(
        isDefault ? 'default' : statement.name?.text ?? 'default',
        statement.body,
      );
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          report(declaration.name.text, bodyOf(declaration.initializer));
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
    const kept = `'use server';
export async function k(t?: string) {
  const person = await ${GUARD}(t, { db });
  return person;
}
export async function unawaited(t?: string) {
  const person = ${GUARD}(t, { db });
}
export async function second(t?: string) {
  const x = 1, person = await ${GUARD}(t, { db });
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
    const reExports = `'use server';
export { thing, other as renamedOther } from './other';
export * from './everything';
export type { Shape } from './shape';
export { type Kind } from './kind';
export type { Local };`;
    const arrows = `'use server';
export const f = async (t?: string) => {
  await ${GUARD}(t, { db });
};
export const g = async () => {
  return 1;
};
export const h = async () => 1;
export const notAFunction = 1;
export const wrapped = wrap(async () => 1);`;
    const aliases = `'use server';
async function guardedWrite(t?: string) {
  await ${GUARD}(t, { db });
}
async function newWrite() { return 1; }
const viaConst = guardedWrite;
export const guardedAlias = viaConst;
export const action = newWrite;`;
    const anonymousDefault = `'use server';
export default async function () { return 1; }`;
    const guardedAnonymousDefault = `'use server';
export default async function (t?: string) {
  await ${GUARD}(t, { db });
}`;
    const defaultAlias = `'use server';
async function newWrite() { return 1; }
export default newWrite;`;
    const guardedDefaultAlias = `'use server';
async function guardedWrite(t?: string) {
  await ${GUARD}(t, { db });
}
export default guardedWrite;`;
    expect(unguardedActions(file, guarded)).toEqual([]);
    expect(unguardedActions(file, late)).toEqual(['b']);
    expect(unguardedActions(file, bare)).toEqual(['c']);
    expect(unguardedActions(file, helper)).toEqual([]);
    expect(unguardedActions(file, kept)).toEqual(['unawaited', 'second']);
    expect(unguardedActions(file, notServer)).toEqual([]);
    expect(unguardedActions(file, exportList)).toEqual(['newWrite', 'renamed']);
    expect(unguardedActions(file, reExports)).toEqual([
      'thing',
      'renamedOther',
      '*',
    ]);
    expect(unguardedActions(file, arrows)).toEqual([
      'g',
      'h',
      'notAFunction',
      'wrapped',
    ]);
    expect(unguardedActions(file, aliases)).toEqual(['action']);
    expect(unguardedActions(file, anonymousDefault)).toEqual(['default']);
    expect(unguardedActions(file, guardedAnonymousDefault)).toEqual([]);
    expect(unguardedActions(file, defaultAlias)).toEqual(['default']);
    expect(unguardedActions(file, guardedDefaultAlias)).toEqual([]);
  });
});
