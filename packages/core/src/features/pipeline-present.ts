import 'server-only';

import type { DataRequest } from '../data-access/types';
import { findPeopleByIds, type RosterPersonRow } from '../data-access/members';
import {
  effectiveSuccessRate,
  terminalProbabilityForStage,
  type PipelineStageDefinition,
  type PipelineTrackDefinition,
} from '../pipeline/constants';
import { unpackDealNote } from '../pipeline/deal-note';
import {
  findStageName,
  findTrackName,
  type PipelineConfig,
} from '../pipeline/pipeline-config';
import type { Deal, DealContact } from '../pipeline/types';
import { cleanProfileText, personName } from './list-members';

export type PipelinePersonRef = {
  handle: string | null;
  name: string | null;
};

export type PipelineContact = {
  firstName: string | null;
  lastName: string | null;
  role: string | null;
  dept: string | null;
  contactType: string | null;
  isPrimary: boolean;
};

export type PresentedDeal = {
  spaceId: number;
  spaceSlug: string;
  dealId: number;
  title: string;
  track: string;
  trackName: string;
  stage: string;
  stageName: string;
  terminal: 'won' | 'lost' | null;
  status: Deal['status'];
  priority: Deal['priority'];
  value: number;
  currency: string;
  successRate: number;
  successRateOverride: number | null;
  country: string | null;
  region: string;
  blocked: boolean;
  blockerReason: string | null;
  nextAction: string | null;
  nextActionDate: string | null;
  notes: string | null;
  tags: string[];
  owner: PipelinePersonRef | null;
  accountManager: PipelinePersonRef | null;
  team: PipelinePersonRef[];
  contacts: PipelineContact[];
  contactPerson: string | null;
  linkedinUrl: string | null;
  contactUrl: string | null;
  submissionDeadline: string | null;
  fundingRateSme: number | null;
  maxProjectSize: number | null;
  expectedPartners: string | null;
  isConsortiumLead: boolean | null;
  eligibleCountries: string[];
  callReference: string | null;
  programme: string | null;
  eligibilityNotes: string | null;
  createdAt: string;
  updatedAt: string;
};

const asPerson = (
  row: RosterPersonRow | undefined,
): PipelinePersonRef | null => {
  if (!row) return null;
  return {
    handle: cleanProfileText(row.slug),
    name: personName(row),
  };
};

const presentContact = (contact: DealContact): PipelineContact => ({
  firstName: contact.firstName?.trim() || null,
  lastName: contact.lastName?.trim() || null,
  role: contact.role?.trim() || null,
  dept: contact.dept?.trim() || null,
  contactType: contact.contactType?.trim() || null,
  isPrimary: contact.isPrimary === true,
});

export function presentDeal(
  deal: Deal,
  spaceSlug: string,
  config: PipelineConfig,
  peopleById: Map<number, RosterPersonRow>,
): PresentedDeal {
  const stage = config.stages.find((item) => item.slug === deal.pipelineStatus);
  const terminal = stage
    ? terminalOf(stage)
    : deal.pipelineStatus === 'Won'
    ? 'won'
    : deal.pipelineStatus === 'Lost'
    ? 'lost'
    : null;
  const { markdown } = unpackDealNote(deal.notes);
  const team = deal.teamMemberIds
    .map((id) => asPerson(peopleById.get(id)))
    .filter((person): person is PipelinePersonRef => person !== null);

  return {
    spaceId: deal.spaceId,
    spaceSlug,
    dealId: deal.id,
    title: deal.title,
    track: deal.pipelineSwimlane,
    trackName: findTrackName(config.tracks, deal.pipelineSwimlane),
    stage: deal.pipelineStatus,
    stageName: findStageName(config.stages, deal.pipelineStatus),
    terminal,
    status: deal.status,
    priority: deal.priority,
    value: deal.value,
    currency: deal.currency,
    successRate: effectiveSuccessRate(
      deal,
      config.probabilities,
      config.stages,
    ),
    successRateOverride: deal.successRate,
    country: deal.country,
    region: deal.region,
    blocked: deal.blocked,
    blockerReason: deal.blockerReason,
    nextAction: deal.nextAction,
    nextActionDate: deal.nextActionDate,
    notes: markdown || null,
    tags: deal.tags,
    owner: asPerson(peopleById.get(deal.ownerId)),
    accountManager:
      deal.accountManagerId == null
        ? null
        : asPerson(peopleById.get(deal.accountManagerId)),
    team,
    contacts: (deal.contacts ?? []).map(presentContact),
    contactPerson: deal.contactPerson,
    linkedinUrl: deal.linkedinUrl,
    contactUrl: deal.contactUrl,
    submissionDeadline: deal.submissionDeadline,
    fundingRateSme: deal.fundingRateSme,
    maxProjectSize: deal.maxProjectSize,
    expectedPartners: deal.expectedPartners,
    isConsortiumLead: deal.isConsortiumLead,
    eligibleCountries: deal.eligibleCountries,
    callReference: deal.callReference,
    programme: deal.programme,
    eligibilityNotes: deal.eligibilityNotes,
    createdAt: deal.createdAt.toISOString(),
    updatedAt: deal.updatedAt.toISOString(),
  };
}

function terminalOf(
  stage: Pick<PipelineStageDefinition, 'slug' | 'terminal'>,
): 'won' | 'lost' | null {
  const value = terminalProbabilityForStage(stage);
  if (value === 100) return 'won';
  if (value === 0) return 'lost';
  return null;
}

export async function peopleForDeals(
  request: DataRequest,
  deals: readonly Deal[],
): Promise<Map<number, RosterPersonRow>> {
  const ids = new Set<number>();
  for (const deal of deals) {
    ids.add(deal.ownerId);
    if (deal.accountManagerId != null) ids.add(deal.accountManagerId);
    for (const id of deal.teamMemberIds) ids.add(id);
  }
  const rows = await findPeopleByIds(request, { ids: [...ids] });
  return new Map(rows.map((row) => [row.id, row]));
}

export function trackList(tracks: readonly PipelineTrackDefinition[]) {
  return [...tracks]
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((track, index) => ({
      slug: track.slug,
      name: track.name,
      position: track.position ?? index,
    }));
}

export function stageList(stages: readonly PipelineStageDefinition[]) {
  return [...stages]
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .map((stage, index) => ({
      slug: stage.slug,
      name: stage.name,
      position: stage.position ?? index,
      terminal: terminalOf(stage),
    }));
}
