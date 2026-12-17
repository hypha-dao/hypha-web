import { headers } from 'next/headers';
import { getEnableHumanChat } from '@hypha-platform/feature-flags';

import { isLoginHostRequest } from '@web/lib/white-label/require-login';
import { isHostCallsOn } from '@web/lib/white-label/calls';

import type { Tab } from '@web/lib/white-label';

import { getSpaceTabs } from './tabs';

/**
 * Whether this request mounts chat (the Matrix engine and the right-hand
 * panel): on a host with login whose Space shows Messages, with human chat on.
 * Never on a read-only host or in the frame, where the tab list has no
 * Messages. A failed read is "no chat" (the Space layout answers the error).
 */
export async function isWhiteLabelChatOn(slug: string): Promise<boolean> {
  if (!isLoginHostRequest(await headers())) return false;
  const [tabs, humanChat] = await Promise.all([
    getSpaceTabs(slug).catch((): Tab[] => []),
    getEnableHumanChat(),
  ]);
  return humanChat && tabs.includes('messages');
}

/**
 * Whether this request shows calls: where chat runs (above) and the host's
 * client turned calls on, unless the kill switch is set (see `calls.ts`).
 */
export async function isWhiteLabelCallsOn(slug: string): Promise<boolean> {
  if (!isHostCallsOn(await headers())) return false;
  return isWhiteLabelChatOn(slug);
}
