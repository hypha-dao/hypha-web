'use client';

import React from 'react';
import Markdown, { type ExtraProps } from 'react-markdown';
import { cn } from '@hypha-platform/ui-utils';
import { DEAL_NOTE_COMPONENTS } from '../../pipeline/components/deal-notes-body';
import {
  dealNoteUrlTransform,
  prepareDealNotesMarkdown,
} from '../../pipeline/lib/deal-notes-markdown';

type MarkdownChildren = { children?: React.ReactNode };

const HEADING_CLASS = 'font-semibold text-foreground first:mt-0';

/** A fenced block scrolls sideways, so a long line never widens the card. */
const CODE_BLOCK_CLASS =
  'overflow-x-auto bg-neutral-3 p-2 text-[12px] leading-relaxed [&>code]:bg-transparent [&>code]:p-0';

const BLOCK_TAG = /^(?:p|ul|ol|pre|blockquote|hr|h[1-6])$/;

/**
 * A list item that holds text only, with no paragraph or list of its own.
 * Markdown puts a line break between the blocks of any other item, and that
 * break must not show.
 */
function holdsTextOnly(node: ExtraProps['node']): boolean {
  return (
    !!node &&
    node.children.every(
      (child) => child.type !== 'element' || !BLOCK_TAG.test(child.tagName),
    )
  );
}

/**
 * The look of a signal description, at the size of the update card. Every
 * block needs a style here: the CSS reset renders an unstyled heading, quote
 * or code block as body text.
 */
const QUEST_UPDATE_COMPONENTS = {
  ...DEAL_NOTE_COMPONENTS,
  h1: ({ children }: MarkdownChildren) => (
    <h1 className={`mt-3 text-[15px] ${HEADING_CLASS}`}>{children}</h1>
  ),
  h2: ({ children }: MarkdownChildren) => (
    <h2 className={`mt-3 text-[14px] ${HEADING_CLASS}`}>{children}</h2>
  ),
  h3: ({ children }: MarkdownChildren) => (
    <h3 className={`mt-2 text-[13px] ${HEADING_CLASS}`}>{children}</h3>
  ),
  h4: ({ children }: MarkdownChildren) => (
    <h4 className={`mt-2 text-[13px] ${HEADING_CLASS}`}>{children}</h4>
  ),
  // A single line break is kept: the composer is a plain text field.
  p: ({ children }: MarkdownChildren) => (
    <p className="whitespace-pre-line">{children}</p>
  ),
  ul: ({ children }: MarkdownChildren) => (
    <ul className="list-outside list-disc space-y-0.5 pl-5 marker:text-neutral-11">
      {children}
    </ul>
  ),
  // A list that starts at 3 keeps its numbers.
  ol: ({ children, start }: MarkdownChildren & { start?: number }) => (
    <ol
      start={start}
      className="list-outside list-decimal space-y-0.5 pl-5 marker:text-neutral-11"
    >
      {children}
    </ol>
  ),
  // A single line break is kept here too, as in a paragraph.
  li: ({ children, node }: MarkdownChildren & ExtraProps) => (
    <li
      className={cn(
        'pl-0.5 [&>ol]:mt-0.5 [&>p]:my-0 [&>ul]:mt-0.5',
        holdsTextOnly(node) && 'whitespace-pre-line',
      )}
    >
      {children}
    </li>
  ),
  blockquote: ({ children }: MarkdownChildren) => (
    <blockquote className="space-y-1.5 border-l-2 border-border pl-3 text-neutral-11">
      {children}
    </blockquote>
  ),
  pre: ({ children }: MarkdownChildren) => (
    <pre className={CODE_BLOCK_CLASS}>{children}</pre>
  ),
  code: ({ children }: MarkdownChildren) => (
    <code className="bg-neutral-3 px-1 text-[12px]">{children}</code>
  ),
  hr: () => <hr className="border-border" />,
  // An update never loads a remote picture: the reader sees its label.
  img: ({ alt, src }: React.ComponentProps<'img'>) => (
    <span>{alt || (typeof src === 'string' ? src : '')}</span>
  ),
};

/**
 * The text of a quest update, with its Markdown: paragraphs, line breaks,
 * lists, quotes, code and http(s) links. Prepared like a signal description
 * and rendered inert, so `{...}`, JSX and HTML in an update show as typed.
 */
export const QuestUpdateBody = React.memo(function QuestUpdateBody({
  text,
}: {
  text: string;
}) {
  const markdown = React.useMemo(() => prepareDealNotesMarkdown(text), [text]);
  if (!markdown) return null;
  return (
    <div
      className="min-w-0 space-y-1.5 text-[13px] leading-relaxed text-foreground [overflow-wrap:anywhere]"
      data-testid="quest-update-body"
    >
      <Markdown
        urlTransform={dealNoteUrlTransform}
        components={QUEST_UPDATE_COMPONENTS}
      >
        {markdown}
      </Markdown>
    </div>
  );
});
