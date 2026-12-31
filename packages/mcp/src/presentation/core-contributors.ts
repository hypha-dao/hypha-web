import { z } from 'zod';
import type {
  CoreContributorListItem,
  CoreContributorUpdateItem,
} from '@hypha-platform/core/server';
import { TOOLS } from '../descriptions';
import { originSchema, presentOrigin } from './origin';
import { userText } from './user-text';

const L = TOOLS.hypha_list_core_contributors.fields;
const U = TOOLS.hypha_list_core_contributor_updates.fields;

const TEXT_CAPS = { name: 120, handle: 60, title: 200, text: 2000 } as const;

export const coreContributorItemSchema = z.object({
  handle: z.string().describe(L.handle),
  isMe: z.boolean().describe(L.isMe),
  url: z.string().describe(L.url),
  roles: z.array(
    z.object({
      title: z.string(),
      status: z.enum(['proposed', 'active', 'rejected', 'expired']),
    }),
  ),
  userText: z
    .object({
      name: z.string().nullable(),
      truncated: z.array(z.enum(['name'])),
    })
    .describe(L.personText),
});

export const coreContributorUpdateItemSchema = z.object({
  createdAt: z.string(),
  links: z.array(
    z.object({
      url: z.string(),
      userText: z.object({
        label: z.string().nullable(),
        truncated: z.array(z.literal('label')),
      }),
    }),
  ),
  origin: originSchema.describe(U.origin),
  userText: z
    .object({
      text: z.string().nullable(),
      truncated: z.array(z.enum(['text'])),
    })
    .describe(U.userText),
});

export function presentCoreContributor(
  item: CoreContributorListItem,
  url: string,
) {
  return {
    handle: item.handle.slice(0, TEXT_CAPS.handle),
    isMe: item.isMe,
    url,
    roles: item.roles.map((role) => ({
      title: role.title.slice(0, TEXT_CAPS.title),
      status: role.status,
    })),
    userText: userText({
      name: { value: item.name, max: TEXT_CAPS.name },
    }),
  };
}

export function presentCoreContributorUpdate(item: CoreContributorUpdateItem) {
  return {
    createdAt: item.createdAt,
    links: item.links.map((link) => ({
      url: link.url,
      userText: userText({
        label: { value: link.label, max: 120 },
      }),
    })),
    origin: presentOrigin(item.origin),
    userText: userText({
      text: { value: item.text, max: TEXT_CAPS.text, atWordBoundary: true },
    }),
  };
}
