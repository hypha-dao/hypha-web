import { z } from 'zod';
import type {
  DealDetail,
  PipelineConfigDetail,
  PipelineContact,
  PipelinePersonRef,
  PresentedDeal,
} from '@hypha-platform/core/server';
import { TOOLS } from '../descriptions';
import { sanitiseUserText } from '../sanitiser';
import { userText } from './user-text';
import { safeWebLink } from './quests';

export const DEAL_STATUSES = [
  'active',
  'on_hold',
  'won',
  'lost',
  'rejected',
] as const;
export const DEAL_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export type DealTextMode = 'none' | 'excerpt' | 'full';

export const DEAL_TEXT_CAPS = {
  title: 200,
  excerpt: 500,
  notes: 20_000,
  nextAction: 500,
  blockerReason: 500,
  contactPerson: 200,
  name: 120,
  handle: 120,
  tag: 50,
  region: 80,
  currency: 8,
  url: 500,
  grantText: 500,
} as const;

const F = TOOLS.hypha_list_deals.fields;
const G = TOOLS.hypha_get_deal.fields;
const C = TOOLS.hypha_get_pipeline_config.fields;

const clean = (
  value: string | null | undefined,
  max: number,
): string | null => {
  if (!value) return null;
  const text = sanitiseUserText(value, max).text;
  return text || null;
};

const personSchema = z.object({
  handle: z.string().nullable(),
  name: z.string().nullable(),
});

const contactSchema = z.object({
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  role: z.string().nullable(),
  dept: z.string().nullable(),
  contactType: z.string().nullable(),
  isPrimary: z.boolean(),
});

const presentPerson = (
  person: PipelinePersonRef | null,
): z.infer<typeof personSchema> | null => {
  if (!person) return null;
  return {
    handle: clean(person.handle, DEAL_TEXT_CAPS.handle),
    name: clean(person.name, DEAL_TEXT_CAPS.name),
  };
};

const presentContact = (contact: PipelineContact) => ({
  firstName: clean(contact.firstName, DEAL_TEXT_CAPS.name),
  lastName: clean(contact.lastName, DEAL_TEXT_CAPS.name),
  role: clean(contact.role, DEAL_TEXT_CAPS.name),
  dept: clean(contact.dept, DEAL_TEXT_CAPS.name),
  contactType: clean(contact.contactType, DEAL_TEXT_CAPS.name),
  isPrimary: contact.isPrimary,
});

export const dealItemSchema = z.object({
  dealId: z.number().describe(F.dealId),
  url: z.string(),
  track: z.string().describe(F.track),
  trackName: z.string(),
  stage: z.string().describe(F.stage),
  stageName: z.string(),
  terminal: z.enum(['won', 'lost']).nullable(),
  status: z.enum(DEAL_STATUSES),
  priority: z.enum(DEAL_PRIORITIES),
  value: z.number(),
  currency: z.string(),
  weightedValue: z.number(),
  successRate: z.number().describe(F.successRate),
  successRateOverride: z.number().nullable(),
  country: z.string().nullable(),
  region: z.string(),
  blocked: z.boolean(),
  nextActionDate: z.string().nullable(),
  submissionDeadline: z.string().nullable(),
  tags: z.array(z.string()),
  owner: personSchema.nullable(),
  accountManager: personSchema.nullable(),
  team: z.array(personSchema),
  userText: z.object({
    title: z.string().nullable(),
    nextAction: z.string().nullable(),
    blockerReason: z.string().nullable(),
    contactPerson: z.string().nullable(),
    truncated: z.array(
      z.enum(['title', 'nextAction', 'blockerReason', 'contactPerson']),
    ),
  }),
});

export const dealDetailSchema = dealItemSchema.extend({
  contacts: z.array(contactSchema),
  linkedinUrl: z.string().nullable(),
  contactUrl: z.string().nullable(),
  fundingRateSme: z.number().nullable(),
  maxProjectSize: z.number().nullable(),
  isConsortiumLead: z.boolean().nullable(),
  eligibleCountries: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
  userText: z.object({
    title: z.string().nullable(),
    notes: z.string().nullable(),
    nextAction: z.string().nullable(),
    blockerReason: z.string().nullable(),
    contactPerson: z.string().nullable(),
    expectedPartners: z.string().nullable(),
    programme: z.string().nullable(),
    callReference: z.string().nullable(),
    eligibilityNotes: z.string().nullable(),
    truncated: z.array(
      z.enum([
        'title',
        'notes',
        'nextAction',
        'blockerReason',
        'contactPerson',
        'expectedPartners',
        'programme',
        'callReference',
        'eligibilityNotes',
      ]),
    ),
  }),
});

export const pipelineConfigSchema = z.object({
  spaceSlug: z.string(),
  url: z.string(),
  regions: z.array(z.string()),
  defaultRegion: z.string(),
  tracks: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      position: z.number(),
    }),
  ),
  stages: z.array(
    z.object({
      slug: z.string(),
      name: z.string(),
      position: z.number(),
      terminal: z.enum(['won', 'lost']).nullable(),
    }),
  ),
  probabilities: z.record(z.string(), z.record(z.string(), z.number())),
  userText: z.object({
    pageTitle: z.string().nullable(),
    itemSingular: z.string().nullable(),
    itemPlural: z.string().nullable(),
    truncated: z.array(z.enum(['pageTitle', 'itemSingular', 'itemPlural'])),
  }),
});

export function presentDealItem(
  deal: PresentedDeal,
  url: string,
): z.infer<typeof dealItemSchema> {
  return {
    dealId: deal.dealId,
    url,
    track: deal.track,
    trackName: sanitiseUserText(deal.trackName, DEAL_TEXT_CAPS.region).text,
    stage: deal.stage,
    stageName: sanitiseUserText(deal.stageName, DEAL_TEXT_CAPS.region).text,
    terminal: deal.terminal,
    status: deal.status,
    priority: deal.priority,
    value: deal.value,
    currency: sanitiseUserText(deal.currency, DEAL_TEXT_CAPS.currency).text,
    weightedValue: (deal.value * deal.successRate) / 100,
    successRate: deal.successRate,
    successRateOverride: deal.successRateOverride,
    country: deal.country,
    region: sanitiseUserText(deal.region, DEAL_TEXT_CAPS.region).text,
    blocked: deal.blocked,
    nextActionDate: deal.nextActionDate,
    submissionDeadline: deal.submissionDeadline,
    tags: deal.tags.map(
      (tag) => sanitiseUserText(tag, DEAL_TEXT_CAPS.tag).text,
    ),
    owner: presentPerson(deal.owner),
    accountManager: presentPerson(deal.accountManager),
    team: deal.team
      .map((person) => presentPerson(person))
      .filter(
        (person): person is z.infer<typeof personSchema> => person !== null,
      ),
    userText: userText({
      title: { value: deal.title, max: DEAL_TEXT_CAPS.title },
      nextAction: { value: deal.nextAction, max: DEAL_TEXT_CAPS.nextAction },
      blockerReason: {
        value: deal.blockerReason,
        max: DEAL_TEXT_CAPS.blockerReason,
      },
      contactPerson: {
        value: deal.contactPerson,
        max: DEAL_TEXT_CAPS.contactPerson,
      },
    }),
  };
}

export function presentDealDetail(
  deal: DealDetail,
  url: string,
): z.infer<typeof dealDetailSchema> {
  const item = presentDealItem(deal, url);
  return {
    ...item,
    contacts: deal.contacts.map(presentContact),
    linkedinUrl: safeWebLink(deal.linkedinUrl),
    contactUrl: safeWebLink(deal.contactUrl),
    fundingRateSme: deal.fundingRateSme,
    maxProjectSize: deal.maxProjectSize,
    isConsortiumLead: deal.isConsortiumLead,
    eligibleCountries: deal.eligibleCountries,
    createdAt: deal.createdAt,
    updatedAt: deal.updatedAt,
    userText: userText({
      title: { value: deal.title, max: DEAL_TEXT_CAPS.title },
      notes: {
        value: deal.notes,
        max: DEAL_TEXT_CAPS.notes,
        atWordBoundary: true,
      },
      nextAction: { value: deal.nextAction, max: DEAL_TEXT_CAPS.nextAction },
      blockerReason: {
        value: deal.blockerReason,
        max: DEAL_TEXT_CAPS.blockerReason,
      },
      contactPerson: {
        value: deal.contactPerson,
        max: DEAL_TEXT_CAPS.contactPerson,
      },
      expectedPartners: {
        value: deal.expectedPartners,
        max: DEAL_TEXT_CAPS.grantText,
      },
      programme: { value: deal.programme, max: DEAL_TEXT_CAPS.grantText },
      callReference: {
        value: deal.callReference,
        max: DEAL_TEXT_CAPS.grantText,
      },
      eligibilityNotes: {
        value: deal.eligibilityNotes,
        max: DEAL_TEXT_CAPS.grantText,
      },
    }),
  };
}

export function presentPipelineConfig(
  config: PipelineConfigDetail,
  url: string,
): z.infer<typeof pipelineConfigSchema> {
  return {
    spaceSlug: config.spaceSlug,
    url,
    regions: config.regions.map(
      (region) => sanitiseUserText(region, DEAL_TEXT_CAPS.region).text,
    ),
    defaultRegion: sanitiseUserText(config.defaultRegion, DEAL_TEXT_CAPS.region)
      .text,
    tracks: config.tracks.map((track) => ({
      slug: track.slug,
      name: sanitiseUserText(track.name, DEAL_TEXT_CAPS.region).text,
      position: track.position,
    })),
    stages: config.stages.map((stage) => ({
      slug: stage.slug,
      name: sanitiseUserText(stage.name, DEAL_TEXT_CAPS.region).text,
      position: stage.position,
      terminal: stage.terminal,
    })),
    probabilities: config.probabilities,
    userText: userText({
      pageTitle: { value: config.pageTitle, max: DEAL_TEXT_CAPS.title },
      itemSingular: { value: config.itemSingular, max: 40 },
      itemPlural: { value: config.itemPlural, max: 40 },
    }),
  };
}

void C;
void G;
