import * as t from '@babel/types';
import { TRANSITION_PRESETS } from '../app/lib/transition.ts';
import { parseSource } from './babel-walk.ts';
import { findPageComponent } from './structure-ops.ts';

export const TRANSITION_NAMES = Object.keys(TRANSITION_PRESETS);

function literal(name: string): string {
  return JSON.stringify(TRANSITION_PRESETS[name], null, 2);
}

function exportedTransition(ast: t.File): t.ExportNamedDeclaration | null {
  for (const stmt of ast.program.body) {
    if (!t.isExportNamedDeclaration(stmt) || !t.isVariableDeclaration(stmt.declaration)) continue;
    if (stmt.declaration.declarations.some((d) => t.isIdentifier(d.id, { name: 'transition' })))
      return stmt;
  }
  return null;
}

function pageAssignment(ast: t.File, component: string): t.ExpressionStatement | null {
  for (const stmt of ast.program.body) {
    if (!t.isExpressionStatement(stmt) || !t.isAssignmentExpression(stmt.expression)) continue;
    const left = stmt.expression.left;
    if (
      t.isMemberExpression(left) &&
      t.isIdentifier(left.object, { name: component }) &&
      t.isIdentifier(left.property, { name: 'transition' })
    )
      return stmt;
  }
  return null;
}

function remove(source: string, node: t.Node): string {
  let from = node.start ?? 0;
  let to = node.end ?? from;
  while (from > 0 && source[from - 1] !== '\n' && /\s/.test(source[from - 1])) from--;
  if (source[to] === '\n') to++;
  return source.slice(0, from) + source.slice(to);
}

/**
 * Sets the deck's transition (`page` null) or one page's, as the named
 * preset written out in full so the file needs no import. `name` null removes it.
 */
export function setTransitionInSource(
  source: string,
  page: number | null,
  name: string | null,
): string | null {
  if (name !== null && !Object.hasOwn(TRANSITION_PRESETS, name)) return null;
  const ast = parseSource(source);
  if (!ast) return null;
  if (page === null) {
    const existing = exportedTransition(ast);
    if (name === null) return existing ? remove(source, existing) : source;
    const text = `export const transition = ${literal(name)};`;
    if (existing) {
      const declarations = (existing.declaration as t.VariableDeclaration).declarations;
      if (declarations.length !== 1) return null;
      return source.slice(0, existing.start ?? 0) + text + source.slice(existing.end ?? 0);
    }
    const trimmed = source.replace(/\s*$/, '');
    return `${trimmed}\n\n${text}\n`;
  }
  const found = findPageComponent(ast, page);
  if (!found?.name) return null;
  const existing = pageAssignment(ast, found.name);
  if (name === null) return existing ? remove(source, existing) : source;
  const text = `${found.name}.transition = ${literal(name)};`;
  if (existing)
    return source.slice(0, existing.start ?? 0) + text + source.slice(existing.end ?? 0);
  const end = found.statement.end;
  if (end == null) return null;
  return `${source.slice(0, end)}\n${text}${source.slice(end)}`;
}
