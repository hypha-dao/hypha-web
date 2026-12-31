'use client';

import React from 'react';
import Markdown from 'react-markdown';
import { SIGNAL_DESCRIPTION_COMPONENTS } from '../../coherence/components/signal-description-body';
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
 * Same look as a signal description. Every block needs a style here: the CSS
 * reset renders an unstyled heading or quote as body text.
 */
export const DEAL_NOTE_COMPONENTS = {
  ...SIGNAL_DESCRIPTION_COMPONENTS,
  a: DealNoteLink,
};

/**
 * Inert markdown for pipeline deal notes. Does not compile MDX expressions or
 * JSX. Ordinary markdown (headings, emphasis, lists, quotes, http(s) links)
 * still renders.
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
        components={DEAL_NOTE_COMPONENTS}
      >
        {markdown}
      </Markdown>
    </div>
  );
}
