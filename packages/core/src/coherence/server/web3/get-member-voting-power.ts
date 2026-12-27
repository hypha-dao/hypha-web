import 'server-only';

import { web3Client } from '../../../common/server/web3-rpc/client';
import { getSpaceDetails } from '../../../space/shared/web3/get-space-details';
import { ONE_MEMBER_ONE_VOTE_SOURCE } from '../../signal-voting';

/**
 * VotingPowerDirectory — resolves a voting power source id to its contract,
 * exactly like DAOProposalsImplementation does when tallying proposal votes.
 * Not part of the wagmi-generated bindings; address from
 * packages/storage-evm/contracts/addresses.txt.
 */
const VOTING_POWER_DIRECTORY_ADDRESS =
  '0x9780a96B4382bdd0Aa6fC41B6b6A68A04c5C5727' as const;

const votingPowerDirectoryAbi = [
  {
    type: 'function',
    name: 'getVotingPowerSourceContract',
    stateMutability: 'view',
    inputs: [{ name: '_id', type: 'uint256' }],
    outputs: [{ type: 'address' }],
  },
] as const;

/** Shared `getVotingPower` view exposed by every voting power source contract. */
const votingPowerSourceAbi = [
  {
    type: 'function',
    name: 'getVotingPower',
    stateMutability: 'view',
    inputs: [
      { name: '_user', type: 'address' },
      { name: '_sourceSpaceId', type: 'uint256' },
    ],
    outputs: [{ type: 'uint256' }],
  },
] as const;

export type MemberVotingPower = {
  votingPower: bigint;
  votingPowerSource: number;
  tokenDecimals: number;
};

/**
 * Reads a member's current voting power from the same on-chain voting power
 * source contract the space uses for proposal voting.
 */
export async function getMemberVotingPower({
  memberAddress,
  web3SpaceId,
}: {
  memberAddress: `0x${string}`;
  web3SpaceId: number;
}): Promise<MemberVotingPower> {
  const spaceDetails = await web3Client.readContract(
    getSpaceDetails({ spaceId: BigInt(web3SpaceId) }),
  );
  const votingPowerSource = Number(spaceDetails[2]);

  const sourceAddress = await web3Client.readContract({
    address: VOTING_POWER_DIRECTORY_ADDRESS,
    abi: votingPowerDirectoryAbi,
    functionName: 'getVotingPowerSourceContract',
    args: [BigInt(votingPowerSource)],
  });

  const votingPower = await web3Client.readContract({
    address: sourceAddress,
    abi: votingPowerSourceAbi,
    functionName: 'getVotingPower',
    args: [memberAddress, BigInt(web3SpaceId)],
  });

  return {
    votingPower,
    votingPowerSource,
    // One member, one vote counts plain integers; token sources are wei-scale.
    tokenDecimals: votingPowerSource === ONE_MEMBER_ONE_VOTE_SOURCE ? 0 : 18,
  };
}

/**
 * The member's current voting power in each space, read the way
 * `DAOProposalsImplementation.vote` reads it: the space's voting power source
 * (from `getSpaceDetails`), resolved through the directory, then that
 * contract's `getVotingPower(member, space)`. Null when a read failed.
 */
export async function readMemberVotingPowerBySpace({
  memberAddress,
  web3SpaceIds,
}: {
  memberAddress: `0x${string}`;
  web3SpaceIds: readonly number[];
}): Promise<Map<number, bigint | null>> {
  const out = new Map<number, bigint | null>();
  const ids = [...new Set(web3SpaceIds)].filter(
    (id) => Number.isInteger(id) && id > 0,
  );
  if (ids.length === 0) return out;

  const details = await web3Client.multicall({
    allowFailure: true,
    contracts: ids.map((id) => getSpaceDetails({ spaceId: BigInt(id) })),
  });
  const sourceBySpace = new Map<number, bigint>();
  details.forEach((result, index) => {
    const id = ids[index]!;
    const source =
      result.status === 'success'
        ? (result.result as readonly unknown[])[2]
        : undefined;
    if (typeof source === 'bigint') sourceBySpace.set(id, source);
    else out.set(id, null);
  });

  const sources = [...new Set(sourceBySpace.values())];
  const sourceContracts =
    sources.length === 0
      ? []
      : await web3Client.multicall({
          allowFailure: true,
          contracts: sources.map((source) => ({
            address: VOTING_POWER_DIRECTORY_ADDRESS,
            abi: votingPowerDirectoryAbi,
            functionName: 'getVotingPowerSourceContract' as const,
            args: [source] as const,
          })),
        });
  const contractBySource = new Map<bigint, `0x${string}`>();
  sourceContracts.forEach((result, index) => {
    if (
      result.status === 'success' &&
      typeof result.result === 'string' &&
      !/^0x0{40}$/i.test(result.result)
    ) {
      contractBySource.set(sources[index]!, result.result as `0x${string}`);
    }
  });

  const readable = [...sourceBySpace].flatMap(([id, source]) => {
    const contract = contractBySource.get(source);
    if (contract) return [{ id, contract }];
    out.set(id, null);
    return [];
  });
  const powers =
    readable.length === 0
      ? []
      : await web3Client.multicall({
          allowFailure: true,
          contracts: readable.map(({ id, contract }) => ({
            address: contract,
            abi: votingPowerSourceAbi,
            functionName: 'getVotingPower' as const,
            args: [memberAddress, BigInt(id)] as const,
          })),
        });
  powers.forEach((result, index) => {
    const { id } = readable[index]!;
    out.set(
      id,
      result.status === 'success' && typeof result.result === 'bigint'
        ? result.result
        : null,
    );
  });
  return out;
}
