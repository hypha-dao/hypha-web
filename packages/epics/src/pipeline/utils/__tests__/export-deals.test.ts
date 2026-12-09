import { describe, expect, it } from 'vitest';
import { splitXlsxText, XLSX_CELL_TEXT_MAX } from '../export-deals';

describe('splitXlsxText', () => {
  it('keeps a note that fits in one cell', () => {
    expect(splitXlsxText('a'.repeat(XLSX_CELL_TEXT_MAX))).toEqual([
      'a'.repeat(XLSX_CELL_TEXT_MAX),
    ]);
  });

  it('splits a longer note without dropping characters', () => {
    const text = 'b'.repeat(XLSX_CELL_TEXT_MAX + 5);
    const parts = splitXlsxText(text);
    expect(parts).toHaveLength(2);
    expect(parts[0]).toHaveLength(XLSX_CELL_TEXT_MAX);
    expect(parts.join('')).toBe(text);
  });

  it('keeps an emoji in the next cell when the cut lands on its first half', () => {
    const emoji = '😀';
    const text = 'a'.repeat(XLSX_CELL_TEXT_MAX - 1) + emoji;
    const parts = splitXlsxText(text);
    expect(parts[0]).toBe('a'.repeat(XLSX_CELL_TEXT_MAX - 1));
    expect(parts[1]).toBe(emoji);
    expect(parts.join('')).toBe(text);
  });
});
