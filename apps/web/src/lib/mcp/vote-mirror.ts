/**
 * The on-chain record of a signal vote, for one channel: sent only while the channel has it on (it
 * is on by default and a channel can opt out). A channel that opted out sends nothing, removals
 * included: an upvote it never published has no removal to publish either. Votes made while it is
 * off are not recorded later.
 */
export function voteMirrorFor<E>(
  channel: { publishVotesOnChain: boolean },
  send: (event: E) => void,
): (event: E) => void {
  return channel.publishVotesOnChain ? send : () => undefined;
}
