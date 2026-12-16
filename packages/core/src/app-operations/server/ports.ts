import type { SignerKind } from '../signing';

/**
 * The server's two provider-specific questions about a person's wallet (#3010), behind small
 * interfaces so the flow does not depend on the provider. Today's implementations are Privy's
 * (`privy-ports.ts`); tests pass their own.
 */

/** The person's wallet, or why it is not known. */
export type WalletResolution =
  | {
      ok: true;
      /** null: the person has no wallet that can sign operations yet. */
      wallet: { address: `0x${string}`; signer: SignerKind } | null;
    }
  | { ok: false };

/**
 * Which wallet acts for a person, by the person's subject (`people.sub`). Read on the server from
 * the wallet provider each time: the address is never stored in a channel's database.
 */
export type WalletResolver = (sub: string) => Promise<WalletResolution>;

/**
 * Whether the wallet session in the person's browser belongs to the same person as the page's
 * session: `proof` is a fresh credential from the wallet provider (Privy: an access token).
 * - `ok`: the same person;
 * - `mismatch`: a valid credential of someone else;
 * - `invalid`: no valid credential (expired, forged, or the provider is not configured).
 */
export type SignerProofCheck = (
  proof: string,
  sub: string,
) => Promise<'ok' | 'mismatch' | 'invalid'>;
