'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { Popover, PopoverContent, PopoverTrigger } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { APP_CHROME_ICON_TRIGGER } from '../common/chrome-radius';
import { ConnectAgentMark } from './connect-agent-mark';
import {
  CONNECT_AGENT_PICK,
  ConnectAgentPanel,
  type ConnectAgentView,
} from './connect-agent-panel';
import { useConnectAgentAvailability } from './use-connect-agent-availability';

/**
 * Header button for the people who may connect an AI app during the pilot (#2717). Renders
 * nothing for anyone else, and nothing while the answer is unknown, so there is no teaser. The
 * icon alone on most widths; the label joins it on very wide screens, where the header has room.
 */
export function ConnectAgentButton({ lang }: { lang?: string }) {
  const t = useTranslations('ConnectAgent');
  const availability = useConnectAgentAvailability();
  const [open, setOpen] = React.useState(false);
  const [view, setView] = React.useState<ConnectAgentView>(CONNECT_AGENT_PICK);

  if (!availability.available) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            APP_CHROME_ICON_TRIGGER,
            'gap-2 [&_svg]:size-5 [&_svg]:stroke-[1.5] 2xl:w-auto 2xl:px-3',
          )}
          title={t('buttonAria')}
          aria-label={t('buttonAria')}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          <ConnectAgentMark className="text-foreground" />
          <span className="hidden whitespace-nowrap text-2 font-medium text-foreground 2xl:inline">
            {t('button')}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={12}
        aria-label={t('title')}
        className="w-[min(22rem,calc(100vw-1.5rem))] rounded-none border-border bg-background-2 p-4 shadow-none"
      >
        <ConnectAgentPanel
          mcpUrl={availability.mcpUrl}
          authUrl={availability.authUrl}
          lang={lang}
          view={view}
          onViewChange={setView}
        />
      </PopoverContent>
    </Popover>
  );
}
