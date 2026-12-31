import type {
  Failure,
  ProposalDraftFailure,
} from '@hypha-platform/core/server';
import { ERRORS } from '../descriptions';
import { failureText } from './run-tool';

/**
 * The text of a write refusal (#2744, #2775). Every text is static and lives in `descriptions`;
 * a refusal reads differently from a read's "not found" only where that leaks nothing (the person
 * can already see the space and the signal).
 */
export function writeFailureText(
  failure: Failure,
  rateLimited: string = ERRORS.writeRateLimited,
): string {
  switch (failure.code) {
    case 'forbidden':
      return ERRORS.writeNotAllowed;
    case 'invalid_identity':
      return ERRORS.noWallet;
    case 'invalid_input':
      return failure.field === 'board'
        ? ERRORS.invalidBoard
        : failure.field === 'mention'
        ? ERRORS.invalidMention
        : failure.field === 'mentionRoster'
        ? ERRORS.mentionNoRoster
        : failure.field === 'mentionAmbiguous'
        ? ERRORS.mentionAmbiguous
        : failure.field === 'replyTo'
        ? ERRORS.invalidReply
        : ERRORS.invalidInput;
    case 'creator_only': {
      const field = failure.field as keyof typeof ERRORS.creatorOnly;
      return Object.hasOwn(ERRORS.creatorOnly, field)
        ? ERRORS.creatorOnly[field]
        : ERRORS.writeNotAllowed;
    }
    case 'archived':
      return ERRORS.signalArchived;
    case 'discussion_unavailable': {
      // A chat that is not connected reads differently by cause: only some are fixed by the person.
      if (failure.field === 'not_linked') {
        // Opening Hypha repairs a missing link and an ended session; not the causes below (#2860).
        return failure.reason === 'environment_unknown' ||
          failure.reason === 'token_unreadable' ||
          failure.reason === 'identity_mismatch'
          ? ERRORS.notLinked.unmatched
          : failure.reason === 'session_failed'
          ? ERRORS.notLinked.session_failed
          : ERRORS.notLinked.no_account;
      }
      const reason = failure.field as keyof typeof ERRORS.discussion;
      return Object.hasOwn(ERRORS.discussion, reason)
        ? ERRORS.discussion[reason]
        : ERRORS.discussion.room;
    }
    case 'conflict':
      return ERRORS.signalConflict;
    case 'rate_limited':
      return failure.retryAfterSeconds
        ? `${rateLimited} Try again in ${failure.retryAfterSeconds} seconds.`
        : rateLimited;
    default:
      return failureText(failure);
  }
}

/**
 * The text of a failed signals list (#2864): a filter on the user's mentions that could not read
 * them says why, by cause; anything else reads as for any read.
 */
export function listSignalsFailureText(failure: Failure): string {
  if (failure.code === 'not_chosen') return ERRORS.attentionNotChosen;
  if (
    failure.code === 'discussion_unavailable' &&
    failure.field === 'not_linked'
  ) {
    return failure.reason === 'environment_unknown' ||
      failure.reason === 'token_unreadable' ||
      failure.reason === 'identity_mismatch'
      ? ERRORS.attentionNotLinked.unmatched
      : failure.reason === 'session_failed'
      ? ERRORS.attentionNotLinked.session_failed
      : ERRORS.attentionNotLinked.no_account;
  }
  return failureText(failure);
}

/**
 * The text of a refusal of the quest writes (#2610 batch 4b). Quest-specific codes first; the rest
 * as for any write, with the quest wording for "not a member or delegate" and the rate limit.
 */
export function questWriteFailureText(
  failure: Failure,
  kind: 'draft' | 'update' | 'task' | 'quest' | 'delete',
): string {
  switch (failure.code) {
    case 'forbidden':
      return failure.field === 'lead'
        ? ERRORS.questLeadOnly
        : failure.field === 'draft'
        ? ERRORS.questDraftAuthorOnly
        : failure.field === 'quest'
        ? kind === 'task'
          ? ERRORS.questTaskMemberOnly
          : kind === 'quest' || kind === 'delete'
          ? ERRORS.questEditMemberOnly
          : ERRORS.questMemberOnly
        : ERRORS.questWriteNotAllowed;
    case 'archived':
      return kind === 'task'
        ? ERRORS.questTaskArchived
        : kind === 'quest'
        ? ERRORS.questEditArchived
        : ERRORS.questArchived;
    case 'not_active':
      return kind === 'task'
        ? ERRORS.questTaskNotActive
        : kind === 'quest'
        ? ERRORS.questEditNotActive
        : ERRORS.questNotActive;
    case 'conflict':
      return failure.field === 'ratified'
        ? ERRORS.questDeleteBlocked
        : failure.field === 'draft'
        ? ERRORS.questDraftConflict
        : writeFailureText(failure);
    case 'limit_reached':
      return ERRORS.questDraftLimit;
    case 'invalid_input':
      return failure.field === 'milestone'
        ? kind === 'task'
          ? ERRORS.invalidTaskMilestone
          : ERRORS.invalidMilestone
        : failure.field === 'assignees'
        ? ERRORS.invalidAssignees
        : failure.field === 'assigneesRoster'
        ? ERRORS.assigneesNoRoster
        : failure.field === 'assigneesRosterUnavailable'
        ? ERRORS.assigneesRosterUnavailable
        : failure.field === 'assigneesAmbiguous'
        ? ERRORS.assigneesAmbiguous
        : failure.field === 'checklist'
        ? ERRORS.invalidChecklist
        : failure.field === 'lead' || failure.field === 'leadRoster'
        ? failure.field === 'leadRoster'
          ? ERRORS.peopleNoRoster
          : ERRORS.invalidLead
        : failure.field === 'leadAmbiguous'
        ? ERRORS.peopleAmbiguous
        : failure.field === 'members' || failure.field === 'membersRoster'
        ? failure.field === 'membersRoster'
          ? ERRORS.peopleNoRoster
          : ERRORS.invalidMembers
        : failure.field === 'membersAmbiguous'
        ? ERRORS.peopleAmbiguous
        : failure.field === 'owner' || failure.field === 'ownerRoster'
        ? failure.field === 'ownerRoster'
          ? ERRORS.peopleNoRoster
          : ERRORS.invalidOwner
        : failure.field === 'ownerAmbiguous'
        ? ERRORS.peopleAmbiguous
        : failure.field === 'deliverables'
        ? ERRORS.invalidDeliverables
        : failure.field === 'empty'
        ? ERRORS.questPatchEmpty
        : writeFailureText(failure);
    default:
      return writeFailureText(
        failure,
        kind === 'draft'
          ? ERRORS.questDraftRateLimited
          : kind === 'task'
          ? ERRORS.questTaskRateLimited
          : kind === 'quest' || kind === 'delete'
          ? ERRORS.questEditRateLimited
          : ERRORS.questUpdateRateLimited,
      );
  }
}

/** The text of a refusal of the discussion tools (#2610 batch 3), read and comment alike. */
export const discussionFailureText = (failure: Failure): string =>
  failure.code === 'archived'
    ? ERRORS.commentArchived
    : writeFailureText(failure, ERRORS.commentRateLimited);

/**
 * The text of a failed Messages read: a chat that is not connected says why, by cause;
 * a bad window or cursor is named; anything else reads as for any read.
 */
export function messagesFailureText(failure: Failure): string {
  if (
    failure.code === 'discussion_unavailable' &&
    failure.field === 'not_linked'
  ) {
    return failure.reason === 'environment_unknown' ||
      failure.reason === 'token_unreadable' ||
      failure.reason === 'identity_mismatch'
      ? ERRORS.messagesNotLinked.unmatched
      : failure.reason === 'session_failed'
      ? ERRORS.messagesNotLinked.session_failed
      : ERRORS.messagesNotLinked.no_account;
  }
  if (failure.code === 'invalid_input' && failure.field === 'cursor') {
    return ERRORS.invalidCursor;
  }
  if (failure.code === 'invalid_input' && failure.field === 'until') {
    return ERRORS.invalidTimeWindow;
  }
  return failureText(failure);
}

/**
 * The text of a refusal of the Compass writes. Compass-specific codes first; discussion
 * refusals use Compass wording so they name the section, not a signal.
 */
export function compassWriteFailureText(
  failure: Failure,
  kind: 'create' | 'update' | 'delete' | 'comment',
): string {
  switch (failure.code) {
    case 'forbidden':
      return failure.field === 'section'
        ? ERRORS.compassNotAllowed
        : ERRORS.compassWriteNotAllowed;
    case 'conflict':
      return failure.field === 'on_voting'
        ? ERRORS.compassOnVoting
        : failure.field === 'removed'
        ? ERRORS.compassRemoved
        : writeFailureText(failure);
    case 'invalid_input':
      return failure.field === 'title'
        ? ERRORS.compassTitle
        : failure.field === 'empty'
        ? ERRORS.compassPatchEmpty
        : writeFailureText(failure);
    case 'discussion_unavailable': {
      if (failure.field === 'not_linked') {
        return failure.reason === 'environment_unknown' ||
          failure.reason === 'token_unreadable' ||
          failure.reason === 'identity_mismatch'
          ? ERRORS.compassNotLinked.unmatched
          : failure.reason === 'session_failed'
          ? ERRORS.compassNotLinked.session_failed
          : ERRORS.compassNotLinked.no_account;
      }
      const reason = failure.field as keyof typeof ERRORS.compassDiscussion;
      return Object.hasOwn(ERRORS.compassDiscussion, reason)
        ? ERRORS.compassDiscussion[reason]
        : ERRORS.compassDiscussion.room;
    }
    default:
      return writeFailureText(
        failure,
        kind === 'create'
          ? ERRORS.compassCreateRateLimited
          : kind === 'comment'
          ? ERRORS.commentRateLimited
          : ERRORS.compassEditRateLimited,
      );
  }
}

/**
 * The text of a refusal of the Pipeline tools. Pipeline-specific codes first; membership
 * refusals use Pipeline wording.
 */
export function pipelineFailureText(
  failure: Failure,
  kind: 'read' | 'create' | 'update' | 'delete' = 'read',
): string {
  switch (failure.code) {
    case 'forbidden':
      return kind === 'read'
        ? ERRORS.pipelineNotAllowed
        : ERRORS.pipelineWriteNotAllowed;
    case 'invalid_input':
      return failure.field === 'track'
        ? ERRORS.invalidTrack
        : failure.field === 'stage'
        ? ERRORS.invalidStage
        : failure.field === 'owner' || failure.field === 'ownerRoster'
        ? failure.field === 'ownerRoster'
          ? ERRORS.peopleNoRoster
          : ERRORS.invalidPipelineOwner
        : failure.field === 'ownerAmbiguous'
        ? ERRORS.peopleAmbiguous
        : failure.field === 'accountManager' ||
          failure.field === 'accountManagerRoster'
        ? failure.field === 'accountManagerRoster'
          ? ERRORS.peopleNoRoster
          : ERRORS.invalidAccountManager
        : failure.field === 'accountManagerAmbiguous'
        ? ERRORS.peopleAmbiguous
        : failure.field === 'teamMembers' ||
          failure.field === 'teamMembersRoster'
        ? failure.field === 'teamMembersRoster'
          ? ERRORS.peopleNoRoster
          : ERRORS.invalidTeamMembers
        : failure.field === 'teamMembersAmbiguous'
        ? ERRORS.peopleAmbiguous
        : failure.field === 'empty'
        ? ERRORS.pipelinePatchEmpty
        : writeFailureText(failure);
    default:
      return writeFailureText(
        failure,
        kind === 'create'
          ? ERRORS.pipelineCreateRateLimited
          : ERRORS.pipelineEditRateLimited,
      );
  }
}

/**
 * The text of a refusal of a core contributor activity post. Role-only refusals
 * are distinct from "not a member of the space".
 */
export function coreContributorWriteFailureText(failure: Failure): string {
  switch (failure.code) {
    case 'forbidden':
      return failure.field === 'role'
        ? ERRORS.coreContributorRoleOnly
        : ERRORS.coreContributorWriteNotAllowed;
    default:
      return writeFailureText(failure, ERRORS.coreContributorUpdateRateLimited);
  }
}

/**
 * The text of a refused proposal draft call. Field problems are listed one per line: each names
 * a field of the form and the rule it broke, never the value that was sent.
 */
export function proposalDraftFailureText(
  failure: ProposalDraftFailure,
): string {
  switch (failure.code) {
    case 'forbidden':
      return ERRORS.proposalDraftWriteNotAllowed;
    case 'limit_reached':
      return ERRORS.proposalDraftLimit;
    case 'conflict':
      return ERRORS.proposalDraftConflict;
    case 'invalid_input':
      if (failure.issues && failure.issues.length > 0) {
        return [
          ERRORS.proposalDraftInvalidFields,
          ...failure.issues.map((issue) =>
            issue.path
              ? `- ${issue.path}: ${issue.message}`
              : `- ${issue.message}`,
          ),
        ].join('\n');
      }
      return failure.field === 'proposalType'
        ? ERRORS.proposalDraftUnknownType
        : failure.field === 'fields'
        ? ERRORS.proposalDraftNoFields
        : ERRORS.invalidInput;
    default:
      return writeFailureText(failure, ERRORS.proposalDraftRateLimited);
  }
}
