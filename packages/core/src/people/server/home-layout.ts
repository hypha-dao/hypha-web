import { sql } from 'drizzle-orm';

import type { DatabaseInstance } from '../../common/server/types';
import {
  type HomeLayout,
  type HomeLayoutInput,
  isUnsetHomeLayout,
  normalizeHomeLayout,
} from '../home-layout';

function errorText(error: unknown): string {
  const parts: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && !seen.has(current)) {
    seen.add(current);
    if (current instanceof Error && current.message) {
      parts.push(current.message);
    } else if (typeof current === 'string' && current) {
      parts.push(current);
    }
    if (typeof current === 'object' && current && 'code' in current) {
      parts.push(String((current as { code?: unknown }).code ?? ''));
    }
    if (typeof current === 'object' && current && 'cause' in current) {
      current = (current as { cause?: unknown }).cause;
    } else {
      break;
    }
  }
  return parts.join('\n');
}

/** Migration 0146 adds `people.home_layout`. Home must load before it exists. */
export function isMissingHomeLayoutColumn(error: unknown): boolean {
  const text = errorText(error);
  if (!text.includes('home_layout')) return false;
  return text.includes('42703') || text.includes('does not exist');
}

function rowsOf(result: unknown): unknown[] {
  if (Array.isArray(result)) return result;
  if (result && typeof result === 'object' && 'rows' in result) {
    const rows = (result as { rows?: unknown }).rows;
    return Array.isArray(rows) ? rows : [];
  }
  return [];
}

function parseStored(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

/**
 * The person's saved Home layout, already sanitized, or null when they never
 * saved one. A database without the column answers null, so Home shows the
 * default layout.
 */
export async function readPersonHomeLayout(
  personId: number,
  { db }: { db: DatabaseInstance },
): Promise<HomeLayoutInput | null> {
  try {
    const result = await db.execute(
      sql`select home_layout from people where id = ${personId} limit 1`,
    );
    const row = rowsOf(result)[0];
    if (!row || typeof row !== 'object') return null;
    const stored = parseStored((row as { home_layout?: unknown }).home_layout);
    if (isUnsetHomeLayout(stored)) return null;
    return normalizeHomeLayout(stored);
  } catch (error) {
    if (isMissingHomeLayoutColumn(error)) return null;
    throw error;
  }
}

/**
 * Save the person's Home layout. `null` goes back to the default. The stored
 * value is always the normalized layout, whatever was sent. Returns the layout
 * Home now renders, or null when no such person exists.
 */
export async function savePersonHomeLayout(
  { personId, layout }: { personId: number; layout: HomeLayoutInput | null },
  { db }: { db: DatabaseInstance },
): Promise<HomeLayout | null> {
  const next = layout == null ? null : normalizeHomeLayout(layout);
  const stored = next == null ? null : JSON.stringify(next);
  const result = await db.execute(
    sql`update people
      set home_layout = ${stored}::jsonb
      where id = ${personId}
      returning id`,
  );
  if (rowsOf(result).length === 0) return null;
  return next ?? normalizeHomeLayout(null);
}
