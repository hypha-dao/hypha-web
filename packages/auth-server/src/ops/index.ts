/**
 * Channel, client, grant, share and source operations (#2781 PR 3, PR 3b; #2785). Every function takes an `OpsContext`, runs
 * in one transaction, writes its audit row in that transaction, and returns plain data. No HTTP
 * surface: the entry point is `cli.ts`; self-service registration (#2792) will reuse these.
 */
export * from './constants';
export { OpsError, type OpsContext, type OpsErrorCode } from './context';
export { writeAudit, type AuditAction, type AuditEntry } from './audit';
export {
  activateChannel,
  createChannel,
  reactivateChannel,
  renameChannel,
  setChannelOnchainVotes,
  revokeChannel,
  suspendChannel,
} from './channels';
export {
  CLIENT_AUTH_TYPES,
  CLIENT_GRANT_TYPES,
  classifyClient,
  createClient,
  hashClientSecret,
  reactivateClient,
  revokeClient,
  rotateClient,
  suspendClient,
  updateClientOrigins,
  updateClientScopes,
  ceilingCommand,
  type UpdateOriginsResult,
  type UpdateScopesResult,
  type ClientAuthType,
  type CreateClientInput,
  type CreateClientResult,
} from './clients';
export { setResourceDisabled } from './resources';
export {
  approveGrant,
  createGrant,
  reactivateGrant,
  revokeGrant,
  suspendGrant,
  updateGrantCeiling,
  validateCeiling,
  type CreateGrantInput,
  type GrantResult,
} from './grants';
export {
  addInclusion,
  createShare,
  endShare,
  listShares,
  removeInclusion,
  type InclusionInput,
  type ShareInput,
  type SharePair,
  type SideResult,
} from './shares';
export {
  addSource,
  checkSource,
  createOpsSecretStore,
  type AddSourceInput,
} from './sources';
export {
  PURGE_DAYS,
  PURGE_MIN_DAYS,
  RECHECK_DAYS,
  listStuckOperations,
  purgeOperations,
  recheckOperations,
  settleOperations,
  type SettleOutcome,
  type StuckOperation,
  type StuckReason,
} from './operations';
export {
  UNKNOWN_CLIENT_GRANT_DAYS,
  reconcile,
  type Finding,
  type FindingCode,
  type ReconcileResult,
} from './reconcile';
