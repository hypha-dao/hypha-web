import type { ComponentType } from 'react';
import {
  Compass,
  Circle,
  FileText,
  Globe,
  Globe2,
  KanbanSquare,
  Radio,
  Scroll,
  Target,
} from 'lucide-react';

import type { CoherenceOpenedChannel } from '../human-chat-panel-context';

export type ChannelGlyphIcon = ComponentType<{
  className?: string;
  strokeWidth?: number;
  'aria-hidden'?: boolean;
}>;

/** Trailing type mark for Messages-opened channels (network earth, signal radio, …). */
export const MESSAGES_CHANNEL_GLYPH: Record<
  CoherenceOpenedChannel,
  ChannelGlyphIcon
> = {
  network: Globe2,
  space: Circle,
  'space-public': Globe,
  ecosystem: Target,
  signal: Radio,
  pipeline: KanbanSquare,
  quest: Scroll,
  proposal: FileText,
  context: Compass,
};

export function messagesChannelGlyph(
  channel: CoherenceOpenedChannel | null | undefined,
): ChannelGlyphIcon | null {
  if (!channel) return null;
  return MESSAGES_CHANNEL_GLYPH[channel] ?? null;
}
