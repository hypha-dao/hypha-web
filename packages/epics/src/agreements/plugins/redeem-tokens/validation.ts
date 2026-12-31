/**
 * The redeem-tokens schemas live in core (`governance/proposal-form-schemas.ts`), where the
 * create form and the server share them. They are re-exported here for the plugin.
 */
export {
  conversionsField,
  schemaRedeemTokens,
} from '@hypha-platform/core/client';
