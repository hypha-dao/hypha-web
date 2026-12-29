// @vitest-environment jsdom
import * as React from 'react';
import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const telemetry = vi.hoisted(() => ({
  data: undefined as
    | {
        enabled: boolean;
        configured: boolean;
        period: string;
        labels: string[];
        consumptionKwh: number[];
        consumptionByMeter: { meterId: number; valuesKwh: number[] }[];
        memberConsumptionKwh?: number[];
        productionBySource: [];
        gridImportKwh: number[];
        gridExportKwh: number[];
        totals: {
          producedKwh: number;
          consumedKwh: number;
          netKwh: number;
          gridImportedKwh: number;
          gridExportedKwh: number;
        };
        dataFrom: string | null;
        dataTo: string | null;
        communityId: number;
      }
    | undefined,
  isLoading: false,
  error: undefined as unknown,
  refresh: vi.fn(),
  requested: undefined as
    | { member?: string; deviceIds?: number[] | null }
    | undefined,
}));

vi.mock('next-intl', () => ({
  useLocale: () => 'en',
  useTranslations: () => (key: string, values?: Record<string, unknown>) => {
    if (values && 'total' in values) {
      return `overWindow:${String(values.total)} ${String(values.unit)}`;
    }
    if (values && 'count' in values) {
      return `liveMeterData:${String(values.count)}`;
    }
    return key;
  },
}));

vi.mock('../../../../hooks/use-space-energy-telemetry', () => ({
  useSpaceEnergyTelemetry: (
    _period: string,
    _spaceSlug: string,
    options?: { member?: string; deviceIds?: number[] | null },
  ) => {
    telemetry.requested = options;
    return {
      data: telemetry.data,
      isLoading: telemetry.isLoading,
      error: telemetry.error,
      refresh: telemetry.refresh,
    };
  },
}));

import { ConsumerConsumptionChart } from '../consumer-consumption-chart';

const SOFIA = '0x1E7333eBEFa2CBd17b06AE2d88008Af914750732';

const baseTelemetry = {
  enabled: true,
  configured: true,
  period: '30d',
  labels: ['2026-11-29', '2026-11-30'],
  consumptionKwh: [297.51, 300],
  consumptionByMeter: [] as { meterId: number; valuesKwh: number[] }[],
  productionBySource: [] as [],
  gridImportKwh: [0, 0],
  gridExportKwh: [0, 0],
  totals: {
    producedKwh: 10,
    consumedKwh: 597.51,
    netKwh: -587.51,
    gridImportedKwh: 0,
    gridExportedKwh: 0,
  },
  dataFrom: '2026-11-29T00:00:00.000Z',
  dataTo: '2026-11-30T00:00:00.000Z',
  communityId: 2,
};

describe('ConsumerConsumptionChart', () => {
  beforeEach(() => {
    telemetry.data = undefined;
    telemetry.isLoading = false;
    telemetry.error = undefined;
    telemetry.requested = undefined;
  });

  it('renders live member consumption from Hypha.API user metrics', () => {
    telemetry.data = {
      ...baseTelemetry,
      memberConsumptionKwh: [27.56, 12.5],
    };

    const { container } = render(
      <ConsumerConsumptionChart
        address={SOFIA}
        deviceIds={[1]}
        spaceSlug="ponta-do-sol-energy-community"
      />,
    );

    expect(telemetry.requested).toEqual({
      member: SOFIA,
      deviceIds: [1],
    });
    expect(container.textContent).toContain('overWindow:40 kwh');
    expect(container.textContent).toContain('liveMeterData:1');
    expect(container.textContent).not.toContain('placeholderConsumption');
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('keeps the placeholder when community telemetry has no member series', () => {
    telemetry.data = { ...baseTelemetry };

    const { container } = render(
      <ConsumerConsumptionChart
        address={SOFIA}
        deviceIds={[1]}
        spaceSlug="ponta-do-sol-energy-community"
      />,
    );

    expect(container.textContent).toContain('placeholderConsumption');
    expect(container.textContent).not.toContain('liveMeterData');
  });

  it('still paints Azure per-meter consumption as live', () => {
    telemetry.data = {
      ...baseTelemetry,
      consumptionByMeter: [{ meterId: 1, valuesKwh: [12, 8] }],
    };

    const { container } = render(
      <ConsumerConsumptionChart
        address={SOFIA}
        deviceIds={[1]}
        spaceSlug="azure-community"
      />,
    );

    expect(container.textContent).toContain('overWindow:20 kwh');
    expect(container.textContent).toContain('liveMeterData:1');
    expect(container.textContent).not.toContain('placeholderConsumption');
  });
});
