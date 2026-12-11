// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignalFeedFilters } from '../../components/signal-feed-filters';

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
  if (!('ResizeObserver' in globalThis)) {
    class ResizeObserverStub {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    Object.defineProperty(globalThis, 'ResizeObserver', {
      writable: true,
      configurable: true,
      value: ResizeObserverStub,
    });
  }
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  cleanup();
});

const messages = {
  Common: { close: 'Close' },
  CoherenceTab: {
    searchSignals: 'Search signals',
    signalFilterSearchPeople: 'Search people',
    filterOptionSearch: 'Search',
    filterNoResults: 'No results',
  },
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
        stage="live"
        onStageChange={() => {}}
        sort="new"
        onSortChange={() => {}}
        timeFrame="week"
        onTimeFrameChange={() => {}}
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
    expect(screen.getByTestId('signal-sort-pill')).toBeTruthy();
    expect(screen.queryByTestId('signal-time-frame-pill')).toBeNull();
  });

  it('opens the filter menu and reports the selected controls', () => {
    const onSortChange = vi.fn();
    const onTimeFrameChange = vi.fn();
    const onPersonChange = vi.fn();
    render(
      <NextIntlClientProvider
        locale="en"
        messages={messages}
        onError={() => {}}
        getMessageFallback={({ key }) => key}
      >
        <SignalFeedFilters
          stage="live"
          onStageChange={() => {}}
          sort="top-power"
          onSortChange={onSortChange}
          timeFrame="week"
          onTimeFrameChange={onTimeFrameChange}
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

    // Sort sits under the search row as outline pills, not inside the filter sheet.
    const sortPill = screen.getByTestId('signal-sort-pill');
    expect(sortPill.className).toContain('border');
    expect(sortPill.className).toContain('rounded-none');
    expect(screen.getByTestId('signal-time-frame-pill').className).toContain(
      'rounded-none',
    );

    expect(screen.queryByText('signalFilterPeople')).toBeNull();
    fireEvent.click(screen.getByTestId('signal-feed-filter-button'));
    expect(screen.getByText('signalFilterPeople')).toBeTruthy();
    expect(screen.getByText('signalFilterDomain')).toBeTruthy();
    expect(screen.getByText('signalFilterByType')).toBeTruthy();

    // Nested MultiSelect stays usable: pick a creator without the menu collapsing.
    fireEvent.click(screen.getByTestId('signal-people-pill'));
    expect(screen.getByText('Ada')).toBeTruthy();
    fireEvent.click(screen.getByText('Ada'));
    expect(onPersonChange).toHaveBeenCalledWith([7]);
    expect(screen.getByText('signalFilterDomain')).toBeTruthy();
  });

  it('expands a filter list inside the phone sheet', () => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: 390,
    });
    const onPersonChange = vi.fn();
    function PhoneFilters() {
      const [personIds, setPersonIds] = useState<number[]>([]);
      return (
        <SignalFeedFilters
          stage="live"
          onStageChange={() => {}}
          sort="new"
          onSortChange={() => {}}
          timeFrame="week"
          onTimeFrameChange={() => {}}
          personIds={personIds}
          people={[
            { id: 7, label: 'Ada' },
            { id: 8, label: 'Bea' },
          ]}
          currentPersonId={null}
          onPersonChange={(next) => {
            onPersonChange(next);
            setPersonIds(next);
          }}
          signalTypes={[]}
          onTypeChange={() => {}}
          domainSlugs={[]}
          domains={[{ slug: 'water', name: 'Water' }]}
          onDomainChange={() => {}}
          titleQuery=""
          onTitleQueryChange={() => {}}
        />
      );
    }
    try {
      render(
        <NextIntlClientProvider
          locale="en"
          messages={messages}
          onError={() => {}}
          getMessageFallback={({ key }) => key}
        >
          <PhoneFilters />
        </NextIntlClientProvider>,
      );

      fireEvent.click(screen.getByTestId('signal-feed-filter-button'));
      expect(screen.queryByRole('option', { name: 'Ada' })).toBeNull();

      fireEvent.click(screen.getByTestId('signal-people-pill'));
      const search = screen.getByRole('searchbox', { name: 'Search people' });
      expect(search.className).toContain('focus-visible:ring-ring');
      expect(search.className).toContain('h-7');
      const list = screen.getByRole('listbox', { name: 'signalFilterPeople' });
      fireEvent.click(screen.getByRole('option', { name: 'Ada' }));

      expect(onPersonChange).toHaveBeenCalledWith([7]);
      expect(screen.getByText('signalFilterDomain')).toBeTruthy();
      expect(list.getAttribute('aria-multiselectable')).toBe('true');
      const ada = screen.getByRole('option', { name: 'Ada' });
      expect(ada.getAttribute('aria-selected')).toBe('true');
      expect(
        screen
          .getByRole('option', { name: 'Bea' })
          .getAttribute('aria-selected'),
      ).toBe('false');
      ada.focus();
      fireEvent.keyDown(ada, { key: 'ArrowDown' });
      expect(document.activeElement).toBe(
        screen.getByRole('option', { name: 'Bea' }),
      );
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Home' });
      expect(document.activeElement).toBe(ada);
    } finally {
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        writable: true,
        value: previousWidth,
      });
    }
  });
});
