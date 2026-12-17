/**
 * The signing side of an app operation (#3010), kept free of any wallet provider.
 *
 * The server builds the call from the stored input; the approval page hands it to a signer and
 * reports back what the signer returned. Which signer runs is decided on the server from the
 * person's wallet (`WalletResolver`), never by the app that asked: the app never learns it.
 *
 * Only one kind exists today (the Privy smart wallet). Another provider is a new kind, a server
 * `WalletResolver` and `SignerProofCheck` for it, and a page `OperationSigner`: the operation
 * record, the routes and the on-chain checks stay as they are.
 */

/** The signers the approval page can run. */
export const SIGNER_KINDS = ['privy-smart-wallet'] as const;
export type SignerKind = (typeof SIGNER_KINDS)[number];

/** One contract call, as any wallet sends it. `value` in wei, as a decimal string. */
export type ChainCall = {
  chainId: number;
  to: `0x${string}`;
  data: `0x${string}`;
  value: string;
};

/**
 * What a signer returns once the call is on its way. A smart account (ERC-4337) returns the user
 * operation hash first and the transaction hash once it is included; a plain wallet returns the
 * transaction hash only. Either is a lookup handle: the server checks the chain itself.
 */
export type SignerHandle =
  | { kind: 'user_operation'; hash: `0x${string}` }
  | { kind: 'transaction'; hash: `0x${string}` };

/** The page side of a signer: sends the server's call and waits for its transaction. */
export interface OperationSigner {
  readonly kind: SignerKind;
  /** Sends the call. Resolves as soon as the wallet returns a handle, before it is included. */
  send(call: ChainCall): Promise<SignerHandle>;
  /** Waits for the transaction that carries the handle. */
  wait(handle: SignerHandle): Promise<{ txHash: `0x${string}` }>;
}

const HASH_RE = /^0x[0-9a-fA-F]{64}$/;

/** A 32-byte hash, as a user operation or transaction hash is written. */
export function isHash(value: unknown): value is `0x${string}` {
  return typeof value === 'string' && HASH_RE.test(value);
}
