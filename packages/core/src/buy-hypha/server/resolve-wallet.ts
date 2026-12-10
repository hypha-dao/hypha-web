import type { Person } from '../../people/types';
import { findPrivySmartWalletAddress } from '../../common/server/privy-smart-wallet';

const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const ZERO = '0x0000000000000000000000000000000000000000';

export function isPayableWallet(address: string | null | undefined): boolean {
  if (!address) return false;
  return ADDRESS_RE.test(address) && address.toLowerCase() !== ZERO;
}

/**
 * Wallet for the signed-in person: the profile address first, else the Privy
 * smart wallet. Never a client-supplied value.
 */
export async function resolveInvestorWalletAddress({
  person,
  privyUserId,
}: {
  person: Pick<Person, 'address'>;
  privyUserId: string;
}): Promise<`0x${string}` | null> {
  if (isPayableWallet(person.address)) {
    return person.address as `0x${string}`;
  }
  const linked = await findPrivySmartWalletAddress(privyUserId);
  if (linked.ok && linked.address && isPayableWallet(linked.address)) {
    return linked.address;
  }
  return null;
}
