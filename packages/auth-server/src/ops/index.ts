/**
 * Channel, client and source operations (#2781 PR 3). Every function takes an `OpsContext`, runs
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
  type ClientAuthType,
  type CreateClientInput,
  type CreateClientResult,
} from './clients';
export {
  addSource,
  checkSource,
  createOpsSecretStore,
  type AddSourceInput,
} from './sources';
export {
  reconcile,
  type Finding,
  type FindingCode,
  type ReconcileResult,
} from './reconcile';
