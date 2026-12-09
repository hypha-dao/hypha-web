'use client';

import React from 'react';
import Markdown from 'react-markdown';
import {
  dealNoteUrlTransform,
  prepareDealNotesMarkdown,
} from '../lib/deal-notes-markdown';

type MarkdownChildren = { children?: React.ReactNode };

function DealNoteLink({
  children,
  href,
}: MarkdownChildren & { href?: string }) {
  const safe = href ? dealNoteUrlTransform(href) : '';
  if (!safe) {
    return <span>{children}</span>;
  }
  return (
    <a
      href={safe}
      className="text-foreground underline decoration-foreground/30 underline-offset-[3px] hover:decoration-foreground"
      target="_blank"
      rel="noreferrer"
    >
      {children}
    </a>
  );
}

/**
 * Inert markdown for pipeline deal notes. Does not compile MDX expressions or
 * JSX. Ordinary markdown (emphasis, lists, http(s) links) still renders.
 */
export function DealNotesBody({ source }: { source: string }) {
  const markdown = React.useMemo(
    () => prepareDealNotesMarkdown(source),
    [source],
  );
  return (
    <div className="max-w-[72ch] text-2 leading-[1.7] text-foreground/90 [overflow-wrap:anywhere]">
      <Markdown
        urlTransform={dealNoteUrlTransform}
        components={{
          p: ({ children }: MarkdownChildren) => (
            <p className="my-3 text-2 leading-[1.7] text-foreground/90 first:mt-0 last:mb-0">
              {children}
            </p>
          ),
          ul: ({ children }: MarkdownChildren) => (
            <ul className="my-3 ml-0 list-outside list-disc space-y-2.5 pl-6 text-2 leading-[1.65] text-foreground marker:text-muted-foreground">
              {children}
            </ul>
          ),
          ol: ({ children }: MarkdownChildren) => (
            <ol className="my-3 ml-0 list-outside list-decimal space-y-2.5 pl-6 text-2 leading-[1.65] text-foreground marker:text-muted-foreground">
              {children}
            </ol>
          ),
          li: ({ children }: MarkdownChildren) => (
            <li className="pl-1.5 [&>p]:my-0">{children}</li>
          ),
          a: DealNoteLink,
          strong: ({ children }: MarkdownChildren) => (
            <strong className="font-semibold text-foreground">
              {children}
            </strong>
          ),
          em: ({ children }: MarkdownChildren) => (
            <em className="italic">{children}</em>
          ),
        }}
      >
        {markdown}
      </Markdown>
    </div>
  );
}
