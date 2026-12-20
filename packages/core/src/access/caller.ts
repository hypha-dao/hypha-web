import type { findPersonBySub } from '../people/server/queries';

type Person = NonNullable<Awaited<ReturnType<typeof findPersonBySub>>>;

/**
 * How a caller arrived through the authorization server. Absent for callers that came by
 * another route (the API's Privy bearer). Additive: nothing that reads a `Caller` without
 * it changes behaviour.
 */
export type CallerVia = {
  /** The OAuth client the person approved (a metadata-document URL or a registered id). */
  clientId: string | null;
  scopes: string[];
  /**
   * Spaces the person chose for this client, as DB space ids. `null` = every space the person
   * can see. In any other space the client gets only what is public, and never writes (the rule
   * is in `policy.ts`); an empty array chooses nothing.
   */
  spaceGrants: number[] | null;
  /**
   * The name the client gave itself, from the token's `client_name` claim: self-declared and
   * unverified, used only as the origin label of what this client writes. `null` when the token
   * carries none. Never read from the authorization server's tables (#2756).
   */
  clientName?: string | null;
};

/**
 * Who is asking. `guest` exists for the API only; the MCP never produces one.
 */
export type Caller =
  | { kind: 'guest' }
  | {
      kind: 'user';
      person: Person;
      address: `0x${string}` | null;
      /**
       * The channel `person.id` and `via.spaceGrants` belong to: both are numbers of one database.
       * Set by `bindCallerToChannel`; `connectionFor` refuses this caller any other channel.
       */
      channelId: string;
      via?: CallerVia;
    };
