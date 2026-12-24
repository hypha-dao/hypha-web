import { describe, expect, it } from 'vitest';
import { decodeFunctionData } from 'viem';

import {
  ENERGY_ADD_MEMBER_ERRORS,
  ENERGY_MAX_MEMBER_METER_COUNT,
  allocateNextEnergyDeviceIds,
  buildAddMemberTransaction,
  collectOccupiedEnergyDeviceIds,
  energyPpaV2Abi,
  prepareAddEnergyMemberOnChain,
} from '../client/contracts';

const PROXY = '0x3333333333333333333333333333333333333333' as const;
const MEMBER = '0x2222222222222222222222222222222222222222' as const;
const EXISTING = '0x1111111111111111111111111111111111111111' as const;
const ZERO = '0x0000000000000000000000000000000000000000' as const;
const ZERO_BYTES32 =
  '0x0000000000000000000000000000000000000000000000000000000000000000' as const;
const UNUSED_DEVICE_SENTINEL = 987_654_321;

const decodeAddMember = (data: `0x${string}`) =>
  decodeFunctionData({
    abi: energyPpaV2Abi,
    data,
  });

describe('allocateNextEnergyDeviceIds', () => {
  it('starts at 1 when nothing is occupied', () => {
    expect(allocateNextEnergyDeviceIds(3, [])).toEqual([1n, 2n, 3n]);
  });

  it('returns no IDs when meterCount is 0', () => {
    expect(allocateNextEnergyDeviceIds(0, [1, 2])).toEqual([]);
  });

  it('skips occupied sequential IDs and fills the next free gaps', () => {
    expect(allocateNextEnergyDeviceIds(2, [1, 3])).toEqual([2n, 4n]);
  });

  it('skips the community export device ID such as 9999', () => {
    const allocated = allocateNextEnergyDeviceIds(2, [1, 2, 9999]);
    expect(allocated).toEqual([3n, 4n]);
    expect(allocated).not.toContain(9999n);
    expect(allocated).not.toContain(BigInt(UNUSED_DEVICE_SENTINEL));
  });

  it('does not allocate the unused-device sentinel when it is occupied', () => {
    const allocated = allocateNextEnergyDeviceIds(1, [UNUSED_DEVICE_SENTINEL]);
    expect(allocated).toEqual([1n]);
    expect(allocated).not.toContain(BigInt(UNUSED_DEVICE_SENTINEL));
  });

  it('rejects a negative meter count', () => {
    expect(() => allocateNextEnergyDeviceIds(-1, [])).toThrow(
      ENERGY_ADD_MEMBER_ERRORS.INVALID_METER_COUNT,
    );
  });

  it('rejects a meter count above the supported maximum', () => {
    expect(() =>
      allocateNextEnergyDeviceIds(ENERGY_MAX_MEMBER_METER_COUNT + 1, []),
    ).toThrow(ENERGY_ADD_MEMBER_ERRORS.INVALID_METER_COUNT);
  });

  it('allocates up to the supported maximum without entering an unbounded loop', () => {
    const allocated = allocateNextEnergyDeviceIds(
      ENERGY_MAX_MEMBER_METER_COUNT,
      [],
    );
    expect(allocated).toHaveLength(ENERGY_MAX_MEMBER_METER_COUNT);
    expect(allocated[0]).toBe(1n);
    expect(allocated.at(-1)).toBe(BigInt(ENERGY_MAX_MEMBER_METER_COUNT));
  });
});

describe('collectOccupiedEnergyDeviceIds', () => {
  it('collects member meters and a non-zero export device', () => {
    const occupied = collectOccupiedEnergyDeviceIds({
      existingMemberAddresses: [EXISTING],
      memberDetails: [{ address: EXISTING, deviceIds: [1, 2] }],
      memberAddressesOk: true,
      exportDeviceId: '9999',
    });
    expect(occupied).toEqual([1n, 2n, 9999n]);
  });

  it('does not reserve export device 0', () => {
    const occupied = collectOccupiedEnergyDeviceIds({
      existingMemberAddresses: [],
      memberDetails: [],
      memberAddressesOk: true,
      exportDeviceId: 0,
    });
    expect(occupied).toEqual([]);
    expect(occupied).not.toContain(0n);
  });

  it('fails closed when a member device list did not load', () => {
    expect(() =>
      collectOccupiedEnergyDeviceIds({
        existingMemberAddresses: [EXISTING],
        memberDetails: [{ address: EXISTING, deviceIds: null }],
        memberAddressesOk: true,
      }),
    ).toThrow(ENERGY_ADD_MEMBER_ERRORS.ROSTER_UNAVAILABLE);
  });

  it('fails closed when getMemberAddresses itself failed', () => {
    expect(() =>
      collectOccupiedEnergyDeviceIds({
        existingMemberAddresses: [],
        memberDetails: [],
        memberAddressesOk: false,
      }),
    ).toThrow(ENERGY_ADD_MEMBER_ERRORS.ROSTER_UNAVAILABLE);
  });

  it('fails closed when the roster array is missing', () => {
    expect(() =>
      collectOccupiedEnergyDeviceIds({
        memberDetails: [],
        memberAddressesOk: true,
      }),
    ).toThrow(ENERGY_ADD_MEMBER_ERRORS.ROSTER_UNAVAILABLE);
  });

  it('fails closed when the export device ID did not load', () => {
    expect(() =>
      collectOccupiedEnergyDeviceIds({
        existingMemberAddresses: [],
        memberDetails: [],
        memberAddressesOk: true,
        exportDeviceId: null,
      }),
    ).toThrow(ENERGY_ADD_MEMBER_ERRORS.ROSTER_UNAVAILABLE);
  });

  it('fails closed when the export device ID is omitted', () => {
    expect(() =>
      collectOccupiedEnergyDeviceIds({
        existingMemberAddresses: [],
        memberDetails: [],
        memberAddressesOk: true,
      }),
    ).toThrow(ENERGY_ADD_MEMBER_ERRORS.ROSTER_UNAVAILABLE);
  });
});

describe('buildAddMemberTransaction', () => {
  it('encodes addMember(address,uint256[],bytes32) against the PPA proxy', () => {
    const tx = buildAddMemberTransaction({
      proxy: PROXY,
      memberAddress: MEMBER,
      deviceIds: [4, 5],
      metadataHash: ZERO_BYTES32,
    });

    expect(tx.target).toBe(PROXY);
    expect(tx.value).toBe(0n);

    const decoded = decodeAddMember(tx.data);
    expect(decoded.functionName).toBe('addMember');
    expect(decoded.args).toEqual([MEMBER, [4n, 5n], ZERO_BYTES32]);
  });

  it('defaults metadataHash to 32 zero bytes', () => {
    const tx = buildAddMemberTransaction({
      proxy: PROXY,
      memberAddress: MEMBER,
      deviceIds: [],
    });
    const decoded = decodeAddMember(tx.data);
    expect(decoded.args[2]).toBe(ZERO_BYTES32);
    expect(decoded.args[1]).toEqual([]);
  });

  it('rejects a zero proxy', () => {
    expect(() =>
      buildAddMemberTransaction({
        proxy: ZERO,
        memberAddress: MEMBER,
        deviceIds: [1],
      }),
    ).toThrow(ENERGY_ADD_MEMBER_ERRORS.NO_COMMUNITY);
  });

  it('rejects a zero member address', () => {
    expect(() =>
      buildAddMemberTransaction({
        proxy: PROXY,
        memberAddress: ZERO,
        deviceIds: [1],
      }),
    ).toThrow(ENERGY_ADD_MEMBER_ERRORS.INVALID_ADDRESS);
  });
});

describe('prepareAddEnergyMemberOnChain — proposal submission path', () => {
  const roster = {
    existingMemberAddresses: [EXISTING],
    memberDetails: [{ address: EXISTING, deviceIds: [1, 2] }],
    memberAddressesOk: true as const,
    exportDeviceId: 9999,
  };

  it('attaches addMember calldata targeting the space PPA proxy', () => {
    const prepared = prepareAddEnergyMemberOnChain({
      proxy: PROXY,
      memberAddress: MEMBER,
      meterCount: '2',
      ...roster,
    });

    expect(prepared.proxy).toBe(PROXY);
    expect(prepared.memberAddress).toBe(MEMBER);
    expect(prepared.deviceIds).toEqual([3, 4]);
    expect(prepared.metadataHash).toBe(ZERO_BYTES32);
    expect(prepared.deviceIds).not.toContain(9999);
    expect(prepared.deviceIds).not.toContain(UNUSED_DEVICE_SENTINEL);

    const extraTransactions = [prepared.transaction];
    const acceptAgreementTx = {
      target: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' as const,
      value: 0,
      data: '0xdeadbeef' as `0x${string}`,
    };
    const transactions = [acceptAgreementTx, ...extraTransactions];
    expect(transactions).toHaveLength(2);
    expect(transactions[1]).toEqual(prepared.transaction);

    const decoded = decodeAddMember(prepared.transaction.data);
    expect(decoded.functionName).toBe('addMember');
    expect(decoded.args).toEqual([MEMBER, [3n, 4n], ZERO_BYTES32]);
  });

  it('serializes a JSON proposal payload without bigint device IDs', () => {
    const prepared = prepareAddEnergyMemberOnChain({
      proxy: PROXY,
      memberAddress: MEMBER,
      meterCount: 1,
      ...roster,
    });
    const payload = {
      contractMethod: 'addMember',
      communityProxyAddress: prepared.proxy,
      memberAddress: prepared.memberAddress,
      deviceIds: prepared.deviceIds.map(String),
      metadataHash: prepared.metadataHash,
    };
    expect(JSON.parse(JSON.stringify(payload))).toEqual(payload);
    expect(payload.deviceIds).toEqual(['3']);
  });

  it('still encodes addMember when meterCount is 0', () => {
    const prepared = prepareAddEnergyMemberOnChain({
      proxy: PROXY,
      memberAddress: MEMBER,
      meterCount: '0',
      existingMemberAddresses: [],
      memberDetails: [],
      memberAddressesOk: true,
      exportDeviceId: 0,
    });
    expect(prepared.deviceIds).toEqual([]);
    const decoded = decodeAddMember(prepared.transaction.data);
    expect(decoded.functionName).toBe('addMember');
    expect(decoded.args[1]).toEqual([]);
  });

  it('rejects a space without an active Energy PPA', () => {
    expect(() =>
      prepareAddEnergyMemberOnChain({
        proxy: undefined,
        memberAddress: MEMBER,
        meterCount: 1,
        existingMemberAddresses: [],
        memberDetails: [],
        memberAddressesOk: true,
      }),
    ).toThrow(ENERGY_ADD_MEMBER_ERRORS.NO_COMMUNITY);
  });

  it('rejects a zero recipient', () => {
    expect(() =>
      prepareAddEnergyMemberOnChain({
        proxy: PROXY,
        memberAddress: ZERO,
        meterCount: 1,
        existingMemberAddresses: [],
        memberDetails: [],
        memberAddressesOk: true,
      }),
    ).toThrow(ENERGY_ADD_MEMBER_ERRORS.INVALID_ADDRESS);
  });

  it('rejects an already-active energy member', () => {
    expect(() =>
      prepareAddEnergyMemberOnChain({
        proxy: PROXY,
        memberAddress: `0x${EXISTING.slice(2).toUpperCase()}`,
        meterCount: 1,
        ...roster,
      }),
    ).toThrow(ENERGY_ADD_MEMBER_ERRORS.MEMBER_EXISTS);
  });

  it('rejects conflicting allocation when the roster cannot be read', () => {
    expect(() =>
      prepareAddEnergyMemberOnChain({
        proxy: PROXY,
        memberAddress: MEMBER,
        meterCount: 1,
        existingMemberAddresses: [EXISTING],
        memberDetails: [{ address: EXISTING, deviceIds: null }],
        memberAddressesOk: true,
      }),
    ).toThrow(ENERGY_ADD_MEMBER_ERRORS.ROSTER_UNAVAILABLE);
  });

  it('rejects a meter count above the supported maximum', () => {
    expect(() =>
      prepareAddEnergyMemberOnChain({
        proxy: PROXY,
        memberAddress: MEMBER,
        meterCount: String(ENERGY_MAX_MEMBER_METER_COUNT + 1),
        existingMemberAddresses: [],
        memberDetails: [],
        memberAddressesOk: true,
        exportDeviceId: 0,
      }),
    ).toThrow(ENERGY_ADD_MEMBER_ERRORS.INVALID_METER_COUNT);
  });

  it('rejects a missing export device ID instead of allocating over it', () => {
    expect(() =>
      prepareAddEnergyMemberOnChain({
        proxy: PROXY,
        memberAddress: MEMBER,
        meterCount: 1,
        existingMemberAddresses: [],
        memberDetails: [],
        memberAddressesOk: true,
        exportDeviceId: null,
      }),
    ).toThrow(ENERGY_ADD_MEMBER_ERRORS.ROSTER_UNAVAILABLE);
  });
});
