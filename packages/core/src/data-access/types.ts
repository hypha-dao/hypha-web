import type { Caller } from '../access/caller';
import type { Origin } from '../origin';

/**
 * Who a data read or write is for when no person is known: a fixed name for a part of the
 * platform (the identity lookup, a job). Never a person and never a client.
 */
export type ServiceActor = { kind: 'service'; name: string };

/**
 * What the one resolver needs to pick a connection: who is acting and in which channel (#2781).
 * It carries no database handle.
 *
 * - A person's request always names its channel: the one the edge resolved from the token and
 *   checked against the channel's grant for the client. Its data comes from that channel's main
 *   source.
 * - A platform read (the identity lookup, the control-plane tables) is a `ServiceActor` with no
 *   channel: the platform database. A service read of a channel's data names the channel.
 */
export type DataRequest =
  | { actor: Caller; channelId: string }
  | { actor: ServiceActor; channelId?: string };

/** What a read feature and the access layer receive: the person and the channel. */
export type ReadCtx = {
  actor: Caller;
  channelId: string;
};

declare const sharedRead: unique symbol;

/**
 * A person reading one Space that another channel shares with theirs (#2785): decided as a visitor
 * of the sharing channel. It carries no person id and no chosen Space ids, because both are numbers
 * of the person's own channel and would name someone or something else in this one. Only the wallet
 * address is the same everywhere; the person's own membership and vote are read by it.
 */
export type SharedVisitor = {
  kind: 'visitor';
  address: `0x${string}` | null;
};

/**
 * The context of a read in a shared source; `channelId` is the sharing channel. Not a `ReadCtx`, so
 * a feature does not accept it until it is written to. Only `access/shared-sources.ts` makes one.
 */
export type SharedReadCtx = {
  readonly actor: SharedVisitor;
  readonly channelId: string;
  /** The on-chain id of the Space that was checked: a lookup by slug answers with no other. */
  readonly web3SpaceId: number;
  readonly [sharedRead]: true;
};

declare const sharedSource: unique symbol;

/**
 * The context for listing the Spaces of a channel that shares with the person's (#2785). Not a
 * `SharedReadCtx`: no Space was checked, so nothing about one Space can be read with it, only the
 * list. Only `access/shared-sources.ts` makes one.
 */
export type SharedSourceCtx = {
  readonly actor: SharedVisitor;
  readonly channelId: string;
  readonly [sharedSource]: true;
};

/**
 * What a write feature receives: the person, the channel, and the origin the edge built for the
 * path the write came through. The feature checks that the origin matches the actor.
 */
export type WriteCtx = {
  actor: Caller;
  origin: Origin;
  channelId: string;
};
