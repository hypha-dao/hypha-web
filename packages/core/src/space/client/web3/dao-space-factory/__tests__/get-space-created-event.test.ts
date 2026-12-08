import { describe, expect, it } from 'vitest';
import { encodeAbiParameters, encodeEventTopics, getAbiItem } from 'viem';
import {
  daoSpaceFactoryImplementationAbi,
  daoSpaceFactoryImplementationAddress,
} from '@hypha-platform/core/generated';
import { getSpaceFromLogs } from '../get-space-created-event';

const factory = daoSpaceFactoryImplementationAddress[8453];
const executor = '0x2222222222222222222222222222222222222222';
const creator = '0x3333333333333333333333333333333333333333';
const other = '0x4444444444444444444444444444444444444444';

const event = getAbiItem({
  abi: daoSpaceFactoryImplementationAbi,
  name: 'SpaceCreated',
});

const spaceCreatedLog = (emitter: string, spaceId: bigint) => {
  const topics = encodeEventTopics({
    abi: daoSpaceFactoryImplementationAbi,
    eventName: 'SpaceCreated',
    args: { spaceId, creator } as never,
  });
  const nonIndexed = event.inputs.filter(
    (input) => !('indexed' in input && input.indexed),
  );
  const values = nonIndexed.map((input) =>
    input.name === 'executor' ? executor : 1n,
  );
  return {
    address: emitter,
    topics,
    data: encodeAbiParameters(nonIndexed as never, values as never),
  };
};

describe('getSpaceFromLogs', () => {
  it('reads the event emitted by the factory', () => {
    const result = getSpaceFromLogs([spaceCreatedLog(factory, 7n)]);
    expect(result?.spaceId).toBe(7n);
    expect(result?.executor.toLowerCase()).toBe(executor);
  });

  it('ignores an event with the same shape from another contract', () => {
    expect(getSpaceFromLogs([spaceCreatedLog(other, 7n)])).toBeUndefined();
  });

  it('takes the factory event when another contract emitted one first', () => {
    const result = getSpaceFromLogs([
      spaceCreatedLog(other, 99n),
      spaceCreatedLog(factory, 7n),
    ]);
    expect(result?.spaceId).toBe(7n);
  });
});
