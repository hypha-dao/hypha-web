import type { DataRequest } from '../data-access/types';
import { failure, type Failure } from '../access/failure';
import { assertDealFitsPipelineConfig } from '../pipeline/pipeline-config';
import type { PipelineConfig } from '../pipeline/pipeline-config';
import { packDealNote, unpackDealNote } from '../pipeline/deal-note';
import type { CreateDealInput, Deal, UpdateDealInput } from '../pipeline/types';
import { resolveHandlesToPeople } from './mention-people';
import { FIELD_RULES } from './pipeline-fields';

export type DealWriteFields = {
  title?: string;
  track?: string;
  stage?: string;
  status?: CreateDealInput['status'];
  priority?: CreateDealInput['priority'];
  value?: number;
  currency?: string;
  country?: string | null;
  region?: string;
  contacts?: CreateDealInput['contacts'];
  contactPerson?: string | null;
  contactEmail?: string | null;
  linkedinUrl?: string | null;
  contactUrl?: string | null;
  teamMembers?: string[];
  accountManager?: string | null;
  successRate?: number | null;
  nextAction?: string | null;
  nextActionDate?: string | null;
  notes?: string | null;
  tags?: string[];
  blocked?: boolean;
  blockerReason?: string | null;
  submissionDeadline?: string | null;
  fundingRateSme?: number | null;
  maxProjectSize?: number | null;
  expectedPartners?: string | null;
  isConsortiumLead?: boolean | null;
  eligibleCountries?: string[];
  callReference?: string | null;
  programme?: string | null;
  eligibilityNotes?: string | null;
  owner?: string;
};

export async function mapDealWriteFields(
  request: DataRequest,
  space: { web3SpaceId: number | null },
  fields: DealWriteFields,
  existing: Deal | null,
  config: PipelineConfig,
): Promise<{ ok: true; patch: UpdateDealInput } | Failure> {
  const track = fields.track;
  const stage = fields.stage;
  try {
    assertDealFitsPipelineConfig(
      {
        pipelineSwimlane: track,
        pipelineStatus: stage,
      },
      config,
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Invalid pipeline fields';
    return failure('invalid_input', message, {
      field: message.includes('track') ? 'track' : 'stage',
    });
  }

  let ownerId: number | undefined;
  if (fields.owner) {
    const resolved = await resolveHandlesToPeople(request, {
      web3SpaceId:
        typeof space.web3SpaceId === 'number' ? space.web3SpaceId : null,
      slugs: [fields.owner],
      field: 'owner',
    });
    if (!resolved.ok) return resolved;
    const person = resolved.people[0];
    if (!person) {
      return failure('invalid_input', FIELD_RULES.owner, { field: 'owner' });
    }
    ownerId = person.id;
  }

  let accountManagerId: number | null | undefined;
  if (fields.accountManager === null) {
    accountManagerId = null;
  } else if (fields.accountManager) {
    const resolved = await resolveHandlesToPeople(request, {
      web3SpaceId:
        typeof space.web3SpaceId === 'number' ? space.web3SpaceId : null,
      slugs: [fields.accountManager],
      field: 'accountManager',
    });
    if (!resolved.ok) return resolved;
    const person = resolved.people[0];
    if (!person) {
      return failure('invalid_input', FIELD_RULES.accountManager, {
        field: 'accountManager',
      });
    }
    accountManagerId = person.id;
  }

  let teamMemberIds: number[] | undefined;
  if (fields.teamMembers) {
    const resolved = await resolveHandlesToPeople(request, {
      web3SpaceId:
        typeof space.web3SpaceId === 'number' ? space.web3SpaceId : null,
      slugs: fields.teamMembers,
      field: 'teamMembers',
    });
    if (!resolved.ok) return resolved;
    teamMemberIds = resolved.people.map((row) => row.id);
  }

  let notes: string | null | undefined;
  if (fields.notes !== undefined) {
    const media = existing
      ? unpackDealNote(existing.notes)
      : { images: [], documents: [], videoUrl: null };
    notes = packDealNote(fields.notes ?? '', {
      images: media.images,
      documents: media.documents,
      videoUrl: media.videoUrl,
    });
  }

  const patch: UpdateDealInput = {};
  if (fields.title !== undefined) patch.title = fields.title;
  if (ownerId !== undefined) patch.ownerId = ownerId;
  if (track !== undefined) patch.pipelineSwimlane = track;
  if (stage !== undefined) patch.pipelineStatus = stage;
  if (fields.status !== undefined) patch.status = fields.status;
  if (fields.priority !== undefined) patch.priority = fields.priority;
  if (fields.value !== undefined) patch.value = fields.value;
  if (fields.currency !== undefined) patch.currency = fields.currency;
  if (fields.country !== undefined) patch.country = fields.country;
  if (fields.region !== undefined) patch.region = fields.region;
  if (fields.contacts !== undefined) patch.contacts = fields.contacts;
  if (fields.contactPerson !== undefined)
    patch.contactPerson = fields.contactPerson;
  if (fields.contactEmail !== undefined)
    patch.contactEmail = fields.contactEmail;
  if (fields.linkedinUrl !== undefined) patch.linkedinUrl = fields.linkedinUrl;
  if (fields.contactUrl !== undefined) patch.contactUrl = fields.contactUrl;
  if (teamMemberIds !== undefined) patch.teamMemberIds = teamMemberIds;
  if (accountManagerId !== undefined) patch.accountManagerId = accountManagerId;
  if (fields.successRate !== undefined) patch.successRate = fields.successRate;
  if (fields.nextAction !== undefined) patch.nextAction = fields.nextAction;
  if (fields.nextActionDate !== undefined)
    patch.nextActionDate = fields.nextActionDate;
  if (notes !== undefined) patch.notes = notes;
  if (fields.tags !== undefined) patch.tags = fields.tags;
  if (fields.blocked !== undefined) patch.blocked = fields.blocked;
  if (fields.blockerReason !== undefined)
    patch.blockerReason = fields.blockerReason;
  if (fields.submissionDeadline !== undefined)
    patch.submissionDeadline = fields.submissionDeadline;
  if (fields.fundingRateSme !== undefined)
    patch.fundingRateSme = fields.fundingRateSme;
  if (fields.maxProjectSize !== undefined)
    patch.maxProjectSize = fields.maxProjectSize;
  if (fields.expectedPartners !== undefined)
    patch.expectedPartners = fields.expectedPartners;
  if (fields.isConsortiumLead !== undefined)
    patch.isConsortiumLead = fields.isConsortiumLead;
  if (fields.eligibleCountries !== undefined)
    patch.eligibleCountries = fields.eligibleCountries;
  if (fields.callReference !== undefined)
    patch.callReference = fields.callReference;
  if (fields.programme !== undefined) patch.programme = fields.programme;
  if (fields.eligibilityNotes !== undefined)
    patch.eligibilityNotes = fields.eligibilityNotes;

  return { ok: true, patch };
}

export const WRITE_CHANGED = [
  'title',
  'owner',
  'track',
  'stage',
  'status',
  'priority',
  'value',
  'currency',
  'country',
  'region',
  'contacts',
  'contactPerson',
  'contactEmail',
  'linkedinUrl',
  'contactUrl',
  'teamMembers',
  'accountManager',
  'successRate',
  'nextAction',
  'nextActionDate',
  'notes',
  'tags',
  'blocked',
  'blockerReason',
  'submissionDeadline',
  'fundingRateSme',
  'maxProjectSize',
  'expectedPartners',
  'isConsortiumLead',
  'eligibleCountries',
  'callReference',
  'programme',
  'eligibilityNotes',
] as const;

export function changedWriteFields(fields: DealWriteFields): string[] {
  return WRITE_CHANGED.filter((key) => fields[key] !== undefined);
}
