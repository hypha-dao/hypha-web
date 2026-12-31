/**
 * The airdrop schemas live in core (`governance/proposal-form-schemas.ts`), where the create
 * form and the server share them. They are re-exported here for the airdrop plugin.
 */
export {
  MAX_AIRDROP_RECIPIENTS,
  airdropRecipientSchema,
  airdropSchema,
  schemaAirdrop,
  type AirdropFormValue,
  type AirdropRecipient,
} from '@hypha-platform/core/client';

export type AirdropMethod = 'transfer' | 'mint';
