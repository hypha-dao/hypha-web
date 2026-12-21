import type {
  UpdateAgreementInput,
  UpdateChangeEntryMethodInput,
} from './types';

/**
 * Runtime allowlists for the proposal update actions.
 * TypeScript drops extra keys only at compile time. A server-action payload can still carry
 * `spaceId`, `creatorId`, `state` or any other column. Only the declared fields below are
 * written, and only when the caller sent them.
 */
const AGREEMENT_UPDATE_KEYS = [
  'leadImage',
  'videoUrl',
  'attachments',
  'web3ProposalId',
  'chatRoomId',
] as const satisfies readonly (keyof UpdateAgreementInput)[];

const CHANGE_ENTRY_METHOD_UPDATE_KEYS = [
  'image',
  'attachments',
  'web3ProposalId',
] as const satisfies readonly (keyof UpdateChangeEntryMethodInput)[];

function pick<T extends object>(input: object, keys: readonly string[]): T {
  const source = input as Record<string, unknown>;
  const picked: Record<string, unknown> = {};
  for (const key of keys) {
    if (source[key] !== undefined) picked[key] = source[key];
  }
  return picked as T;
}

export function pickAgreementUpdateFields(input: object): UpdateAgreementInput {
  return pick<UpdateAgreementInput>(input, AGREEMENT_UPDATE_KEYS);
}

export function pickChangeEntryMethodUpdateFields(
  input: object,
): UpdateChangeEntryMethodInput {
  return pick<UpdateChangeEntryMethodInput>(
    input,
    CHANGE_ENTRY_METHOD_UPDATE_KEYS,
  );
}
