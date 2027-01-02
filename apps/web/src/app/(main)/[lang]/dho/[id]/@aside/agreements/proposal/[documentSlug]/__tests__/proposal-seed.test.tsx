// @vitest-environment jsdom
import React from 'react';
import { renderToString } from 'react-dom/server';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import useSWR from 'swr';

import { ProposalSeed } from '../proposal-seed';

/**
 * The proposal's document is in the screen's first render, before any effect
 * runs, and the whole seed still replaces it when it arrives.
 */

// The real hook, without the rest of the package's index.
vi.mock(
  '@hypha-platform/epics',
  () =>
    import(
      '../../../../../../../../../../../../../packages/epics/src/common/use-promise-value'
    ),
);

const SLUG = 'ratify-compass';
const KEY = [`/api/v1/documents/${SLUG}/`];
const CORE_KEY = [4242, 'proposalDetails'];
const document = {
  id: 987_654_321,
  slug: SLUG,
  title: 'Title sentinel 7f3a',
  description: 'Body sentinel 91cd',
  web3ProposalId: 4242,
} as never;

const neverAnswers = () => new Promise<never>(() => undefined);

function Screen() {
  const { data } = useSWR<{ title: string; description: string }>(
    KEY,
    neverAnswers,
  );
  const { data: core } = useSWR<string>(CORE_KEY, neverAnswers);
  return (
    <div>
      <h1>{data?.title ?? 'no-title'}</h1>
      <p>{data?.description ?? 'no-body'}</p>
      <span data-testid="core">{core ?? 'no-core'}</span>
    </div>
  );
}

afterEach(cleanup);

describe('ProposalSeed', () => {
  it('has the document in a render that runs no effect', () => {
    // A server render runs no effect: what it prints is what a first render has.
    const html = renderToString(
      <ProposalSeed
        initial={{ documentSlug: SLUG, document }}
        seed={neverAnswers()}
      >
        <Screen />
      </ProposalSeed>,
    );
    expect(html).toContain('Title sentinel 7f3a');
    expect(html).toContain('Body sentinel 91cd');
    expect(html).toContain('no-core');
  });

  it('has nothing without a document, as before', () => {
    const html = renderToString(
      <ProposalSeed seed={neverAnswers()}>
        <Screen />
      </ProposalSeed>,
    );
    expect(html).toContain('no-title');
    expect(html).toContain('no-body');
  });

  it('applies the whole seed when it arrives', async () => {
    let answer: (value: unknown) => void = () => undefined;
    const seed = new Promise<never>((resolve) => {
      answer = resolve as (value: unknown) => void;
    });
    render(
      <ProposalSeed initial={{ documentSlug: SLUG, document }} seed={seed}>
        <Screen />
      </ProposalSeed>,
    );
    expect(screen.getByRole('heading').textContent).toBe('Title sentinel 7f3a');
    expect(screen.getByTestId('core').textContent).toBe('no-core');

    await act(async () => {
      answer({
        documentSlug: SLUG,
        document,
        proposalCore: 'core sentinel c41e',
      });
      await seed;
    });
    expect(screen.getByTestId('core').textContent).toBe('core sentinel c41e');
    expect(screen.getByRole('heading').textContent).toBe('Title sentinel 7f3a');
  });

  it('applies a seed that arrives late when the page came without one', async () => {
    const seed = Promise.resolve({ documentSlug: SLUG, document }) as never;
    render(
      <ProposalSeed seed={seed}>
        <Screen />
      </ProposalSeed>,
    );
    await act(async () => {
      await seed;
    });
    expect(screen.getByRole('heading').textContent).toBe('Title sentinel 7f3a');
  });
});
