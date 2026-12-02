'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { Download } from 'lucide-react';
import {
  buildTokenHoldingsCsv,
  tokenHoldingsCsvFilename,
} from '@hypha-platform/core/client';

import {
  downloadCsv,
  fetchTokenHoldings,
  TOKEN_HOLDINGS_EXPORT_QUERY,
} from './token-holdings-api';

type ExportTokenHoldersButtonProps = {
  spaceSlug: string;
  getAccessToken: (() => Promise<string | null>) | undefined;
};

export function ExportTokenHoldersButton({
  spaceSlug,
  getAccessToken,
}: ExportTokenHoldersButtonProps) {
  const tTokenHoldings = useTranslations('TokenHoldingsDashboard');
  const [isExporting, setIsExporting] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const inFlightRef = React.useRef(false);

  const handleExport = React.useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setIsExporting(true);
    setErrorMessage(null);
    try {
      const data = await fetchTokenHoldings(
        spaceSlug,
        getAccessToken,
        TOKEN_HOLDINGS_EXPORT_QUERY,
      );
      if (data.holders_complete === false) {
        setErrorMessage(tTokenHoldings('exportHoldersIncomplete'));
        return;
      }
      const csv = buildTokenHoldingsCsv(data.tokens);
      downloadCsv(tokenHoldingsCsvFilename(spaceSlug), csv);
    } catch {
      setErrorMessage(tTokenHoldings('exportHoldersError'));
    } finally {
      inFlightRef.current = false;
      setIsExporting(false);
    }
  }, [getAccessToken, spaceSlug, tTokenHoldings]);

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={isExporting}
        aria-busy={isExporting}
        aria-label={tTokenHoldings('exportHoldersAria')}
        className="inline-flex shrink-0 items-center gap-1.5 text-1 text-neutral-11 underline-offset-4 hover:text-foreground hover:underline disabled:opacity-60"
        onClick={() => {
          void handleExport();
        }}
      >
        <Download className="size-3.5" strokeWidth={1.5} aria-hidden />
        {isExporting
          ? tTokenHoldings('exportingHolders')
          : tTokenHoldings('exportHolders')}
      </button>
      {errorMessage ? (
        <span role="alert" className="text-1 text-error-11">
          {errorMessage}
        </span>
      ) : null}
    </div>
  );
}
