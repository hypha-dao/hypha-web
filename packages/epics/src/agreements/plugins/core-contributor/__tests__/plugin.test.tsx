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
import de from '../../../../../../i18n/src/messages/de.json';
import { useLocalizedProposalResolver } from '../../../../governance/hooks/use-localized-proposal-resolver';

vi.mock('../../components/common/recipient-field', () => ({
  RecipientField: () => null,
}));
vi.mock('../../components/common/token-payout-field-array', () => ({
  TokenPayoutFieldArray: () => null,
}));
vi.mock('../../../../treasury', () => ({
  useTokens: () => ({ tokens: [], isLoading: false }),
}));

import { CoreContributorPlugin } from '../plugin';

// The create form validates this field with the same schema piece.
const schema = z.object({
  timeCommitmentPercent: schemaCoreContributorRole.shape.timeCommitmentPercent,
});

const ERRORS = messages.AgreementFlow.plugins.coreContributor.errors;

function Harness({
  onPublish,
  timeCommitmentPercent,
}: {
  onPublish: (values: unknown) => void;
  timeCommitmentPercent?: number;
}) {
  const t = useTranslations('AgreementFlow');
  const resolver = useLocalizedProposalResolver(schema, t);
  const form = useForm({
    resolver,
    defaultValues: {
      roleTitle: 'Community steward',
      durationValue: 6,
      durationUnit: 'months',
      timeCommitmentPercent,
      compensationPeriod: 'month',
      responsibilities: [{ text: 'Host weekly calls' }],
    },
  });
  return (
    <Form {...form}>
      {/* No noValidate, like the shared proposal form: the browser's own
          validation runs on publish, so a native error would block it. */}
      <form onSubmit={form.handleSubmit((values) => onPublish(values))}>
        <CoreContributorPlugin spaceSlug="vault-test" members={[]} />
        <button type="submit">Publish</button>
      </form>
    </Form>
  );
}

function renderPlugin(
  props: { timeCommitmentPercent?: number } = {},
  locale: { code: string; messages: typeof messages } = {
    code: 'en',
    messages,
  },
) {
  const onPublish = vi.fn();
  render(
    <NextIntlClientProvider locale={locale.code} messages={locale.messages}>
      <Harness onPublish={onPublish} {...props} />
    </NextIntlClientProvider>,
  );
  return { onPublish };
}

function timeCommitmentInput() {
  return screen.getByLabelText(/^Time commitment/) as HTMLInputElement;
}

async function publishWith(value: string) {
  fireEvent.change(timeCommitmentInput(), { target: { value } });
  fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
}

afterEach(cleanup);

describe('Core Contributor form: time commitment', () => {
  it('is a required percent field, empty by default, with a numeric keypad', () => {
    renderPlugin();
    const input = timeCommitmentInput();

    expect(input.value).toBe('');
    expect(input.type).toBe('text');
    expect(input.inputMode).toBe('numeric');
    expect(input.placeholder).toBe(
      messages.AgreementFlow.plugins.coreContributor.timeCommitmentPlaceholder,
    );
    // The percent sign sits inside the field, next to the input.
    expect(input.parentElement?.querySelector('svg')).not.toBeNull();
    // Marked required the same way as Duration: same label, same mark.
    const label = screen.getByText('Time commitment');
    const durationLabel = screen.getByText('Duration');
    expect(label.tagName).toBe('LABEL');
    expect(label.className).toBe(durationLabel.className);
    expect(label.textContent).toBe(
      durationLabel.textContent?.replace('Duration', 'Time commitment'),
    );
    expect(label.textContent).not.toBe('Time commitment');
    expect(
      screen.getByText(
        messages.AgreementFlow.plugins.coreContributor.timeCommitmentHint,
      ),
    ).toBeTruthy();
  });

  it('sits in the basics section, after the duration and before the compensation', () => {
    renderPlugin();
    const input = timeCommitmentInput();
    expect(
      input
        .closest('[data-proposal-section]')
        ?.getAttribute('data-proposal-section'),
    ).toBe('basics');

    const duration = screen.getByLabelText(/^Duration/);
    const period = screen.getByText('Compensation period');
    expect(
      duration.compareDocumentPosition(input) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      input.compareDocumentPosition(period) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it.each([
    ['1', 1],
    ['100', 100],
    ['37', 37],
  ])('publishes %s as the number %s', async (typed, expected) => {
    const { onPublish } = renderPlugin();
    await publishWith(typed);

    await waitFor(() => expect(onPublish).toHaveBeenCalledTimes(1));
    expect(onPublish).toHaveBeenCalledWith({ timeCommitmentPercent: expected });
    expect(screen.queryByText(/^Time commitment must/)).toBeNull();
  });

  it('leaves the browser nothing to validate, so only the form reports errors', () => {
    renderPlugin();
    const input = timeCommitmentInput();

    for (const attribute of [
      'min',
      'max',
      'step',
      'required',
      'pattern',
      'minlength',
      'maxlength',
    ]) {
      expect(input.hasAttribute(attribute)).toBe(false);
    }
    for (const value of ['', '0', '-5', '101', '50.5', '1e2', 'abc']) {
      fireEvent.change(input, { target: { value } });
      // What was typed stays in the field for the form to judge.
      expect(input.value).toBe(value);
      expect(input.validity.valid).toBe(true);
      expect(input.checkValidity()).toBe(true);
      expect(input.validationMessage).toBe('');
      expect(input.form?.checkValidity()).toBe(true);
    }
  });

  it.each([
    ['0', ERRORS.timeCommitmentMin],
    ['-5', ERRORS.timeCommitmentMin],
    ['101', ERRORS.timeCommitmentMax],
    ['50.5', ERRORS.timeCommitmentWhole],
    ['1e2', ERRORS.timeCommitmentNumber],
    ['abc', ERRORS.timeCommitmentNumber],
  ])('refuses %s and shows why under the field', async (typed, message) => {
    const { onPublish } = renderPlugin();
    // The browser's tooltip is what an `invalid` event on the input opens.
    const onNativeInvalid = vi.fn();
    timeCommitmentInput().addEventListener('invalid', onNativeInvalid);
    await publishWith(typed);

    const error = await screen.findByText(message);
    expect(onNativeInvalid).not.toHaveBeenCalled();
    // Said once: no other time commitment error anywhere in the form.
    expect(screen.getAllByText(/^Time commitment must/)).toHaveLength(1);
    // Shown in the field's own message slot, the one the input points at.
    const slot = error.closest('[aria-live="polite"]');
    expect(slot).not.toBeNull();
    expect(
      timeCommitmentInput().getAttribute('aria-describedby')?.split(' '),
    ).toContain(slot?.id);
    expect(timeCommitmentInput().getAttribute('aria-invalid')).toBe('true');
    expect(onPublish).not.toHaveBeenCalled();
  });

  it('refuses an empty field and asks for a value', async () => {
    const { onPublish } = renderPlugin();
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    expect(await screen.findByText(ERRORS.timeCommitmentRequired)).toBeTruthy();
    expect(onPublish).not.toHaveBeenCalled();
  });

  it('shows a value the form was opened with, as a resubmit does', () => {
    renderPlugin({ timeCommitmentPercent: 60 });
    expect(timeCommitmentInput().value).toBe('60');
  });

  it('shows the errors in the language of the page', async () => {
    renderPlugin(
      {},
      { code: 'de', messages: de as unknown as typeof messages },
    );
    const input = screen.getByLabelText(/^Zeitaufwand/) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '101' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    expect(
      await screen.findByText(
        de.AgreementFlow.plugins.coreContributor.errors.timeCommitmentMax,
      ),
    ).toBeTruthy();
  });
});
