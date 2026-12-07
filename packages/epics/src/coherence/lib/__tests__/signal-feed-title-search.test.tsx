// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignalFeedFilters } from '../../components/signal-feed-filters';

afterEach(() => {
  cleanup();
});

const messages = {
  Common: { close: 'Close' },
  CoherenceTab: { searchSignals: 'Search signals' },
};

function SearchHarness({
  onTitleQueryChange,
}: {
  onTitleQueryChange: (value: string) => void;
}) {
  const [titleQuery, setTitleQuery] = useState('');
  return (
    <NextIntlClientProvider
      locale="en"
      messages={messages}
      onError={() => {}}
      getMessageFallback={({ key }) => key}
    >
      <SignalFeedFilters
        stage="open"
        onStageChange={() => {}}
        sort="new"
        onSortChange={() => {}}
        personIds={[]}
        people={[]}
        currentPersonId={null}
        onPersonChange={() => {}}
        signalTypes={[]}
        onTypeChange={() => {}}
        domainSlugs={[]}
        domains={[]}
        onDomainChange={() => {}}
        titleQuery={titleQuery}
        onTitleQueryChange={(next) => {
          setTitleQuery(next);
          onTitleQueryChange(next);
        }}
      />
    </NextIntlClientProvider>
  );
}

describe('signal title search', () => {
  it('keeps its accessible label and reports what is typed', () => {
    const onTitleQueryChange = vi.fn();
    render(<SearchHarness onTitleQueryChange={onTitleQueryChange} />);

    const field = screen.getByRole('searchbox', { name: 'Search signals' });
    fireEvent.change(field, { target: { value: 'roads' } });

    expect(onTitleQueryChange).toHaveBeenCalledWith('roads');
  });

  it('opens the filter menu and reports the selected controls', () => {
    const onSortChange = vi.fn();
    const onPersonChange = vi.fn();
    render(
      <NextIntlClientProvider
        locale="en"
        messages={messages}
        onError={() => {}}
        getMessageFallback={({ key }) => key}
      >
        <SignalFeedFilters
          stage="open"
          onStageChange={() => {}}
          sort="new"
          onSortChange={onSortChange}
          personIds={[]}
          people={[{ id: 7, label: 'Ada' }]}
          currentPersonId={null}
          onPersonChange={onPersonChange}
          signalTypes={[]}
          onTypeChange={() => {}}
          domainSlugs={[]}
          domains={[{ slug: 'water', name: 'Water' }]}
          onDomainChange={() => {}}
          titleQuery=""
          onTitleQueryChange={() => {}}
        />
      </NextIntlClientProvider>,
    );

    expect(screen.queryByText('signalFilterPeople')).toBeNull();
    fireEvent.click(screen.getByTestId('signal-feed-filter-button'));
    expect(screen.getByText('signalFilterPeople')).toBeTruthy();
    expect(screen.getByText('signalFilterDomain')).toBeTruthy();
    expect(screen.getByText('signalFilterByType')).toBeTruthy();
    expect(screen.getByTestId('signal-sort-tabs')).toBeTruthy();

    fireEvent.click(screen.getByTestId('signal-sort-top-voters'));
    expect(onSortChange).toHaveBeenCalledWith('top-voters');
  });
});
