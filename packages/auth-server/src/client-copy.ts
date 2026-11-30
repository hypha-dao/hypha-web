import type { ClientKind } from './consent';

/**
 * Which message tells the person who is asking, chosen by how the app was identified. The words
 * live in the app's message files (namespace AuthServer, identity.info.<key>, shown behind the
 * badge's (i) on the consent and connected-apps pages); the values are filled in there. Nothing
 * here is shown without going through that namespace.
 * - cimd: the host of the client id is proven (Hypha read the app's metadata from it).
 * - dcr: the app registered itself and chose its name; the name is a claim nobody checked.
 * - registered: pre-registered with Hypha; shows the app's own host when it has one.
 */
export type ClientCopyKey =
  | 'cimd'
  | 'dcr'
  | 'registered'
  | 'registeredWithHost';

export function describeClient(input: {
  kind: ClientKind;
  name: string;
  /** Proven host for `cimd` (the host of its client id); ignored for `dcr`. */
  host: string;
  redirectHost: string;
}): {
  key: ClientCopyKey;
  values: { name: string; host: string; redirectHost: string };
} {
  const { kind, name, host, redirectHost } = input;
  const key: ClientCopyKey =
    kind === 'cimd'
      ? 'cimd'
      : kind === 'dcr'
      ? 'dcr'
      : host
      ? 'registeredWithHost'
      : 'registered';
  // A dcr app has no proven host, so none is passed on.
  return {
    key,
    values: { name, host: kind === 'dcr' ? '' : host, redirectHost },
  };
}

/**
 * The badge the consent and connected-apps pages show next to the app's name. It says only what
 * Hypha checked, and it never lets a name stand for an app on its own:
 * - `registered`: Hypha added the app itself;
 * - `domain`: the app's details are published at its client-id address (Hypha read them from
 *   there); the badge is that address. It does not say where the app runs, and the name and
 *   details are whatever that address says;
 * - `unverified`: the app registered itself and chose its name (or a CIMD app without a host,
 *   which cannot happen, fails closed here).
 */
export type ClientBadge =
  | { kind: 'registered'; host: string }
  | { kind: 'domain'; host: string }
  | { kind: 'unverified' };

export function badgeForClient(input: {
  kind: ClientKind;
  host: string;
}): ClientBadge {
  if (input.kind === 'registered')
    return { kind: 'registered', host: input.host };
  if (input.kind === 'cimd' && input.host)
    return { kind: 'domain', host: input.host };
  return { kind: 'unverified' };
}
