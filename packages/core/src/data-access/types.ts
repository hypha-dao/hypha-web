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

/**
 * What a write feature receives: the person, the channel, and the origin the edge built for the
 * path the write came through. The feature checks that the origin matches the actor.
 */
export type WriteCtx = {
  actor: Caller;
  origin: Origin;
  channelId: string;
};
