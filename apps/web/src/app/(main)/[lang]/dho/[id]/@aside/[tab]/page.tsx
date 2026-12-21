import { notFound } from 'next/navigation';

/**
 * A `[tab]` index with no static `@aside/<tab>` folder is not a space screen.
 * Known tabs each have their own aside page, and that static page wins over
 * this dynamic segment. Matching every other name here used to turn an
 * unknown tab into a successful empty page.
 */
export default function TabAsideIndex(): never {
  notFound();
}
