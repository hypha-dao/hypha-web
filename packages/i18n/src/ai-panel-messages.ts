import type { Locale } from './routing';
import { deepMerge, resolveLocale, type Messages } from './message-utils';
import enMessages from './messages/en.json';
import deMessages from './messages/de.json';
import esMessages from './messages/es.json';
import frMessages from './messages/fr.json';
import ptMessages from './messages/pt.json';
import mkMessages from './messages/mk.json';
import nlMessages from './messages/nl.json';
import noMessages from './messages/no.json';

/**
 * The `AiPanel` namespace of every locale, for browser code that reads it
 * outside the intl provider (a label has to be matched in every language).
 *
 * Browser code must not import `./messages` for this: that module holds the
 * full catalog of every locale, about 3 MB of script on the first load of
 * every page. Each catalog is read here with a plain `.AiPanel` access, which
 * lets the bundler keep that one namespace and drop the rest of the file. A
 * computed access (`catalog[name]`) or passing the catalog around would keep
 * all of it.
 */
const aiPanelByLocale: Record<Locale, Messages> = {
  en: enMessages.AiPanel as Messages,
  de: deMessages.AiPanel as Messages,
  es: esMessages.AiPanel as Messages,
  fr: frMessages.AiPanel as Messages,
  pt: ptMessages.AiPanel as Messages,
  mk: mkMessages.AiPanel as Messages,
  nl: nlMessages.AiPanel as Messages,
  no: noMessages.AiPanel as Messages,
};

/**
 * Same value as `getLocaleMessagesSync(locale).messages.AiPanel`: the
 * locale's namespace over the English one, so a missing key reads English.
 */
export function getAiPanelMessagesSync(
  localeInput: string | null | undefined,
): Messages {
  const locale = resolveLocale(localeInput);
  return deepMerge(aiPanelByLocale.en, aiPanelByLocale[locale] ?? {});
}
