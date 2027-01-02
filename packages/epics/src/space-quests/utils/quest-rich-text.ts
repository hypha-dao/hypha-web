import { canonicalizeRichTextMarkdown } from '@hypha-platform/ui';

export {
  parseQuestRichText,
  questRichTextPlain,
  tokenizeQuestInlineMarkdown,
  type QuestInlineToken,
  type QuestRichTextBlock,
} from './quest-rich-text-read';

/**
 * Editor save for Goal, Scope, Success, and milestone descriptions.
 * Italic from `*x*` or `_x_` is kept as italic. The string is stable if saved again.
 */
export function storedQuestRichText(markdown: string): string {
  return canonicalizeRichTextMarkdown(markdown);
}

/** Deliverable name, link, and note are plain inputs, not rich text. */
export function storedQuestPlainField(value: string): string {
  return value.trim();
}
