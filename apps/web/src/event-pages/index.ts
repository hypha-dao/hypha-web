import 'server-only';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** The languages each hosted event page is written in, best first. */
const EVENT_PAGES: Record<string, readonly string[]> = {
  'test-hypha-episode-0': ['en'],
};

/** The page of an event in the wanted language, else in its first one. Null when it has none. */
export async function readEventPage(
  slug: string,
  lang: string,
): Promise<{ lang: string; html: string } | null> {
  const langs = Object.hasOwn(EVENT_PAGES, slug) ? EVENT_PAGES[slug]! : [];
  const found = langs.find((own) => own === lang) ?? langs[0];
  if (!found) return null;
  // Both parts come from the list above, never from the URL.
  const file = path.join(
    process.cwd(),
    'src/event-pages',
    slug,
    `${found}.html`,
  );
  return { lang: found, html: await readFile(file, 'utf8') };
}
