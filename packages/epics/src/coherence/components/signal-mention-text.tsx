'use client';

import React from 'react';
import Link from 'next/link';
import { useLocale } from 'next-intl';
import {
  personProfileHref,
  splitSignalMentionText,
} from '@hypha-platform/core/client';
import { stripDescription, stripMarkdown } from '@hypha-platform/ui-utils';

export function SignalMentionText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const lang = useLocale();
  // Unescape TipTap `\~` / `\[` / … before splitting and plain-text stripping
  // so DB strings like `@\~Bart` become `@Bart`, not `@\Bart`.
  const cleaned = React.useMemo(() => stripDescription(text), [text]);
  const segments = React.useMemo(
    () => splitSignalMentionText(cleaned),
    [cleaned],
  );
  const plainPart = (part: string) =>
    stripMarkdown(part, {
      orderedListMarkers: false,
      unorderedListMarkers: false,
    }).replace(/@~/g, '@');

  if (segments.every((segment) => segment.type === 'text')) {
    return <span className={className}>{plainPart(cleaned)}</span>;
  }

  return (
    <span className={className}>
      {segments.map((segment, index) => {
        if (segment.type === 'text') {
          return (
            <React.Fragment key={index}>
              {plainPart(segment.value)}
            </React.Fragment>
          );
        }
        return (
          <Link
            key={`${segment.mention.slug}-${index}`}
            href={personProfileHref(segment.mention.slug, lang)}
            className="font-medium text-accent-11 underline-offset-2 hover:underline"
          >
            @{segment.mention.label}
          </Link>
        );
      })}
    </span>
  );
}
