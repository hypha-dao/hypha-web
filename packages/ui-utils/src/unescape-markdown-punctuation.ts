/**
 * Undo CommonMark / TipTap backslash escapes for punctuation
 * (`\~`, `\_`, `\*`, `\[`, …) so plain-text previews show the typed
 * characters. Same set as TipTap’s markdown serializer.
 */
export function unescapeMarkdownPunctuation(text: string): string {
  if (!text) return '';
  return text.replace(/\\([\\`*_{}[\]()#+.!|>~-])/g, '$1');
}
