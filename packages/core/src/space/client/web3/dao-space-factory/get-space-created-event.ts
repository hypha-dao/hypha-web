import { parseEventLogs } from 'viem';
import {
  daoSpaceFactoryImplementationAbi,
  daoSpaceFactoryImplementationAddress,
} from '@hypha-platform/core/generated';
import { base } from 'viem/chains';

const factoryAddress = daoSpaceFactoryImplementationAddress[base.id];

/** Only logs emitted by the factory contract count. */
const fromFactory = (log: { address?: string }) =>
  typeof log.address === 'string' &&
  log.address.toLowerCase() === factoryAddress.toLowerCase();

/**
 * Extract the SpaceCreated event from transaction logs
 * @param logs - The transaction logs to parse
 * @returns The SpaceCreated event if found, undefined otherwise
 */
export const getSpaceCreatedEvent = (logs: any[]) => {
  try {
    // Parse logs for the specific event
    const spaceCreatedEvents = parseEventLogs({
      abi: daoSpaceFactoryImplementationAbi,
      logs: logs.filter(fromFactory),
      eventName: 'SpaceCreated',
    });

    if (spaceCreatedEvents.length > 0) {
      return spaceCreatedEvents[0];
    }
    return undefined;
  } catch (error) {
    console.error('Failed to parse SpaceCreated event:', error);
    return undefined;
  }
};

export const getSpaceFromLogs = (logs: any[]) => {
  const event = getSpaceCreatedEvent(logs);
  if (event) {
    return event.args;
  }
  return undefined;
};
