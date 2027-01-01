// @vitest-environment jsdom
import * as React from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { NextIntlClientProvider, useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { schemaCoreContributorRole } from '@hypha-platform/core/client';
import { Form } from '@hypha-platform/ui';
import messages from '../../../../../../i18n/src/messages/en.json';
import { useLocalizedProposalResolver } from '../../../../governance/hooks/use-localized-proposal-resolver';

const payoutArrayProps = vi.hoisted(() => ({
  last: undefined as Record<string, unknown> | undefined,
}));

vi.mock('../../components/common/recipient-field', () => ({
  RecipientField: () => null,
}));
vi.mock('../../components/common/token-payout-field-array', () => ({
  TokenPayoutFieldArray: (props: Record<string, unknown>) => {
    payoutArrayProps.last = props;
    return null;
  },
}));
vi.mock('../../../../treasury', () => ({
  useTokens: () => ({ tokens: [], isLoading: false }),
}));

import { CoreContributorPlugin } from '../plugin';

// The create form validates these fields with the same schema pieces.
const schema = z.object({
  compensationPeriod: schemaCoreContributorRole.shape.compensationPeriod,
  payouts: schemaCoreContributorRole.shape.payouts,
});

const COPY = messages.AgreementFlow.plugins.coreContributor;
const TOKEN = '0x2222222222222222222222222222222222222222';

type Compensation = {
  compensationPeriod?: string;
  payouts: { amount: string; token: string }[];
};

/** The two fields as the create form opens them: no period, one blank row. */
const LEFT_EMPTY: Compensation = {
  compensationPeriod: undefined,
  payouts: [{ amount: '', token: '' }],
};

function Harness({
  compensation,
  onPublish,
  onRefused,
}: {
  compensation: Compensation;
  onPublish: (values: unknown) => void;
  onRefused: (errors: unknown) => void;
}) {
  const t = useTranslations('AgreementFlow');
  const resolver = useLocalizedProposalResolver(schema, t);
  const form = useForm({
    resolver,
    defaultValues: {
      roleTitle: 'Community steward',
      durationValue: 6,
      durationUnit: 'months',
      timeCommitmentPercent: 50,
      responsibilities: [{ text: 'Host weekly calls' }],
      ...compensation,
    },
  });
  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit(
          (values) => onPublish(values),
          (errors) => onRefused(errors),
        )}
      >
        <CoreContributorPlugin spaceSlug="vault-test" members={[]} />
        <button type="submit">Publish</button>
      </form>
    </Form>
  );
}

function renderPlugin(compensation: Compensation = LEFT_EMPTY) {
  const onPublish = vi.fn();
  const onRefused = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <Harness
        compensation={compensation}
        onPublish={onPublish}
        onRefused={onRefused}
      />
    </NextIntlClientProvider>,
  );
  return { onPublish, onRefused };
}

function publish() {
  fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
}

function periodTrigger() {
  return screen.getByRole('combobox', { name: COPY.compensationPeriod });
}

/** What the open period list calls on its items and jsdom does not have. */
function installListSupport() {
  if (!HTMLElement.prototype.hasPointerCapture) {
    HTMLElement.prototype.hasPointerCapture = () => false;
  }
  if (!HTMLElement.prototype.setPointerCapture) {
    HTMLElement.prototype.setPointerCapture = () => undefined;
  }
  if (!HTMLElement.prototype.releasePointerCapture) {
    HTMLElement.prototype.releasePointerCapture = () => undefined;
  }
  if (!HTMLElement.prototype.scrollIntoView) {
    HTMLElement.prototype.scrollIntoView = () => undefined;
  }
}

/** Opens the period list and chooses the option with this text. */
async function choosePeriod(optionText: string) {
  installListSupport();
  const trigger = periodTrigger();
  fireEvent.pointerDown(trigger, { button: 0, pointerId: 1 });
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('option', { name: optionText }));
}

afterEach(() => {
  payoutArrayProps.last = undefined;
  cleanup();
});

describe('Core Contributor form: optional compensation', () => {
  it('marks neither the compensation period nor the expected compensation as required', () => {
    renderPlugin();

    // A required label carries the mark after its text; this one does not.
    const period = screen.getByText(COPY.compensationPeriod);
    expect(period.tagName).toBe('LABEL');
    expect(period.textContent).toBe(COPY.compensationPeriod);
    expect(period.children).toHaveLength(0);
    const duration = screen.getByText(COPY.duration);
    expect(duration.textContent).not.toBe(COPY.duration);
    expect(duration.children.length).toBeGreaterThan(0);

    expect(payoutArrayProps.last).toMatchObject({
      name: 'payouts',
      label: COPY.compensation,
      markRequired: false,
    });
  });

  it('opens with no period chosen, showing the placeholder', () => {
    renderPlugin();
    const trigger = screen.getByRole('combobox', {
      name: COPY.compensationPeriod,
    });
    expect(trigger.textContent).toBe(COPY.compensationPeriodPlaceholder);
  });

  it('publishes with both fields left empty, with no error shown', async () => {
    const { onPublish, onRefused } = renderPlugin();
    publish();

    await waitFor(() => expect(onPublish).toHaveBeenCalledTimes(1));
    const published = onPublish.mock.calls[0]![0] as Record<string, unknown>;
    expect(published.payouts).toEqual([]);
    expect(published.compensationPeriod).toBeUndefined();
    expect(onRefused).not.toHaveBeenCalled();
    expect(screen.queryByText(COPY.errors.periodRequired)).toBeNull();
  });

  it('publishes a period without expected compensation', async () => {
    const { onPublish } = renderPlugin({
      ...LEFT_EMPTY,
      compensationPeriod: 'quarter',
    });
    expect(
      screen.getByRole('combobox', { name: COPY.compensationPeriod })
        .textContent,
    ).toBe(COPY.periods.quarter);
    publish();

    await waitFor(() => expect(onPublish).toHaveBeenCalledTimes(1));
    expect(onPublish.mock.calls[0]![0]).toMatchObject({
      compensationPeriod: 'quarter',
      payouts: [],
    });
  });

  it('publishes expected compensation without a period', async () => {
    const { onPublish } = renderPlugin({
      compensationPeriod: undefined,
      payouts: [{ amount: '500', token: TOKEN }],
    });
    publish();

    await waitFor(() => expect(onPublish).toHaveBeenCalledTimes(1));
    const published = onPublish.mock.calls[0]![0] as Record<string, unknown>;
    expect(published.payouts).toEqual([{ amount: '500', token: TOKEN }]);
    expect(published.compensationPeriod).toBeUndefined();
  });

  it('still refuses a half-filled compensation row, at that row', async () => {
    const { onPublish, onRefused } = renderPlugin({
      compensationPeriod: undefined,
      payouts: [{ amount: '500', token: '' }],
    });
    publish();

    await waitFor(() => expect(onRefused).toHaveBeenCalledTimes(1));
    const errors = onRefused.mock.calls[0]![0] as {
      payouts: { token?: { message?: string } }[];
    };
    expect(Object.keys(errors)).toEqual(['payouts']);
    expect(errors.payouts[0]?.token?.message).toBe('Please select a token');
    expect(onPublish).not.toHaveBeenCalled();
  });

  it('clears a period the form was opened with: the old period is no longer shown and none is published', async () => {
    // As a draft or a resubmitted role restores it.
    const { onPublish, onRefused } = renderPlugin({
      ...LEFT_EMPTY,
      compensationPeriod: 'quarter',
    });
    expect(periodTrigger().textContent).toBe(COPY.periods.quarter);

    await choosePeriod(COPY.compensationPeriodPlaceholder);

    await waitFor(() =>
      expect(periodTrigger().textContent).toBe(
        COPY.compensationPeriodPlaceholder,
      ),
    );
    expect(periodTrigger().textContent).not.toContain(COPY.periods.quarter);
    publish();

    await waitFor(() => expect(onPublish).toHaveBeenCalledTimes(1));
    const published = onPublish.mock.calls[0]![0] as Record<string, unknown>;
    expect(published.compensationPeriod).toBeUndefined();
    expect(published.payouts).toEqual([]);
    expect(onRefused).not.toHaveBeenCalled();
    // Still cleared after publishing: the restored period has not come back.
    expect(periodTrigger().textContent).toBe(
      COPY.compensationPeriodPlaceholder,
    );
  });

  it('replaces a period the form was opened with by the one chosen', async () => {
    const { onPublish } = renderPlugin({
      ...LEFT_EMPTY,
      compensationPeriod: 'quarter',
    });

    await choosePeriod(COPY.periods.year);

    await waitFor(() =>
      expect(periodTrigger().textContent).toBe(COPY.periods.year),
    );
    publish();
    await waitFor(() => expect(onPublish).toHaveBeenCalledTimes(1));
    expect(onPublish.mock.calls[0]![0]).toMatchObject({
      compensationPeriod: 'year',
    });
  });
});
