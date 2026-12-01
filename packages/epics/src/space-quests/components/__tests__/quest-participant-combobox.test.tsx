// @vitest-environment jsdom

import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Combobox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@hypha-platform/ui';
import type { Person } from '@hypha-platform/core/client';
import { EditQuestMembersModal } from '../quest-section-edit-modals';

function installDomStubs() {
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
  if (!('ResizeObserver' in globalThis)) {
    class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal('ResizeObserver', ResizeObserver);
  }
}

function waitMs(ms: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

const OPTIONS = [
  {
    value: '4',
    label: 'Ada Lovelace',
    searchText: 'ada lovelace ada ada@example.com',
  },
  {
    value: '5',
    label: 'Grace Hopper',
    searchText: 'grace hopper hopper',
  },
];

function searchInput() {
  return document.querySelector(
    '[data-hypha-combobox-content] input',
  ) as HTMLInputElement | null;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('quest participant combobox in a dialog', () => {
  it('auto-focuses search, filters the roster, and shows an empty state', async () => {
    installDomStubs();
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Edit participants</DialogTitle>
          <DialogDescription>
            Who is on this quest, and what concrete outcomes each person owns
          </DialogDescription>
          <Combobox
            options={OPTIONS}
            placeholder="Choose or search a participant…"
            searchPlaceholder="Search participants…"
            emptyListMessage="No participants found."
            allowEmptyChoice={false}
          />
        </DialogContent>
      </Dialog>,
    );

    const focusSpy = vi.spyOn(HTMLInputElement.prototype, 'focus');
    const trigger = document.querySelector('[role="combobox"]');
    expect(trigger).not.toBeNull();
    fireEvent.pointerDown(trigger as HTMLElement, { button: 0, pointerId: 1 });
    fireEvent.click(trigger as HTMLElement);
    await waitMs(50);

    expect(trigger?.getAttribute('aria-expanded')).toBe('true');
    const input = searchInput();
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);
    const parentDialog = (trigger as HTMLElement).closest('[role="dialog"]');
    expect(parentDialog?.contains(input)).toBe(true);
    expect(focusSpy.mock.instances).toContain(input);

    fireEvent.change(input as HTMLInputElement, { target: { value: 'ada' } });
    const filteredLabels = Array.from(
      document.querySelectorAll('[data-hypha-combobox-content] [cmdk-item]'),
    ).map((node) => node.textContent ?? '');
    expect(filteredLabels.some((text) => text.includes('Ada Lovelace'))).toBe(
      true,
    );
    expect(filteredLabels.some((text) => text.includes('Grace Hopper'))).toBe(
      false,
    );

    fireEvent.change(input as HTMLInputElement, {
      target: { value: 'zzz-no-such-participant' },
    });
    expect(
      document.querySelector('[data-hypha-combobox-content]')?.textContent,
    ).toContain('No participants found.');

    fireEvent.change(input as HTMLInputElement, { target: { value: 'ada' } });
    const adaOption = Array.from(
      document.querySelectorAll('[data-hypha-combobox-content] [cmdk-item]'),
    ).find((node) => node.textContent?.includes('Ada Lovelace'));
    expect(adaOption).toBeTruthy();
    fireEvent.pointerDown(adaOption as HTMLElement);
    fireEvent.click(adaOption as HTMLElement);
    await waitMs(50);
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
  });

  it('wires the edit-participants copy as the dialog description', () => {
    const ada = {
      id: 4,
      name: 'Ada',
      surname: 'Lovelace',
    } as Person;
    render(
      <EditQuestMembersModal
        open
        onOpenChange={() => undefined}
        members={[]}
        spaceMembers={[ada]}
        onSave={() => undefined}
      />,
    );

    const dialog = screen.getByRole('dialog');
    const descriptionId = dialog.getAttribute('aria-describedby');
    expect(descriptionId).toBeTruthy();
    expect(document.getElementById(descriptionId ?? '')?.textContent).toContain(
      'Who is on this quest, and what concrete outcomes each person owns',
    );
  });

  it('leaves focus on another dialog field after an outside click', async () => {
    installDomStubs();
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Edit participants</DialogTitle>
          <DialogDescription>
            Who is on this quest, and what concrete outcomes each person owns
          </DialogDescription>
          <Combobox
            options={OPTIONS}
            placeholder="Choose or search a participant…"
            searchPlaceholder="Search participants…"
            emptyListMessage="No participants found."
            allowEmptyChoice={false}
          />
          <input data-testid="other-field" />
        </DialogContent>
      </Dialog>,
    );

    const trigger = document.querySelector('[role="combobox"]');
    expect(trigger).not.toBeNull();
    fireEvent.pointerDown(trigger as HTMLElement, { button: 0, pointerId: 1 });
    fireEvent.click(trigger as HTMLElement);
    await waitMs(50);
    expect(trigger?.getAttribute('aria-expanded')).toBe('true');

    const other = screen.getByTestId('other-field');
    fireEvent.pointerDown(other);
    other.focus();
    fireEvent.click(other);
    await waitMs(50);
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(other);
  });

  it('closes on the first outside click after pressing the search field', async () => {
    installDomStubs();
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Edit participants</DialogTitle>
          <DialogDescription>
            Who is on this quest, and what concrete outcomes each person owns
          </DialogDescription>
          <Combobox
            options={OPTIONS}
            placeholder="Choose or search a participant…"
            searchPlaceholder="Search participants…"
            emptyListMessage="No participants found."
            allowEmptyChoice={false}
          />
          <input data-testid="other-field" />
        </DialogContent>
      </Dialog>,
    );

    const trigger = document.querySelector('[role="combobox"]');
    expect(trigger).not.toBeNull();
    fireEvent.pointerDown(trigger as HTMLElement, { button: 0, pointerId: 1 });
    fireEvent.click(trigger as HTMLElement);
    await waitMs(50);
    expect(trigger?.getAttribute('aria-expanded')).toBe('true');

    const input = searchInput();
    expect(input).not.toBeNull();
    fireEvent.pointerDown(input as HTMLInputElement);
    fireEvent.click(input as HTMLInputElement);
    expect(trigger?.getAttribute('aria-expanded')).toBe('true');

    const other = screen.getByTestId('other-field');
    fireEvent.pointerDown(other);
    other.focus();
    fireEvent.click(other);
    await waitMs(50);
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(other);
  });

  it('Tab closes the picker and moves focus to the next field after the trigger', async () => {
    installDomStubs();
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Edit participants</DialogTitle>
          <DialogDescription>
            Who is on this quest, and what concrete outcomes each person owns
          </DialogDescription>
          <Combobox
            options={OPTIONS}
            placeholder="Choose or search a participant…"
            searchPlaceholder="Search participants…"
            emptyListMessage="No participants found."
            allowEmptyChoice={false}
          />
          <input data-testid="other-field" />
        </DialogContent>
      </Dialog>,
    );

    const trigger = document.querySelector('[role="combobox"]');
    expect(trigger).not.toBeNull();
    fireEvent.pointerDown(trigger as HTMLElement, { button: 0, pointerId: 1 });
    fireEvent.click(trigger as HTMLElement);
    await waitMs(50);
    const input = searchInput();
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(input as HTMLInputElement, { key: 'Tab' });
    await waitMs(50);
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(screen.getByTestId('other-field'));
  });

  it('Tab skips hidden fields after the trigger', async () => {
    installDomStubs();
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Edit participants</DialogTitle>
          <DialogDescription>
            Who is on this quest, and what concrete outcomes each person owns
          </DialogDescription>
          <Combobox
            options={OPTIONS}
            placeholder="Choose or search a participant…"
            searchPlaceholder="Search participants…"
            emptyListMessage="No participants found."
            allowEmptyChoice={false}
          />
          <div hidden>
            <input data-testid="hidden-field" />
          </div>
          <input data-testid="other-field" />
        </DialogContent>
      </Dialog>,
    );

    const trigger = document.querySelector('[role="combobox"]');
    expect(trigger).not.toBeNull();
    fireEvent.pointerDown(trigger as HTMLElement, { button: 0, pointerId: 1 });
    fireEvent.click(trigger as HTMLElement);
    await waitMs(50);
    const input = searchInput();
    expect(input).not.toBeNull();
    fireEvent.keyDown(input as HTMLInputElement, { key: 'Tab' });
    await waitMs(50);
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(screen.getByTestId('other-field'));
  });

  it('restores trigger focus after an outside click when not in a dialog', async () => {
    installDomStubs();
    render(
      <>
        <Combobox
          options={OPTIONS}
          placeholder="Choose or search a participant…"
          searchPlaceholder="Search participants…"
          emptyListMessage="No participants found."
          allowEmptyChoice={false}
        />
        <input data-testid="page-field" />
      </>,
    );

    const trigger = document.querySelector('[role="combobox"]');
    expect(trigger).not.toBeNull();
    fireEvent.pointerDown(trigger as HTMLElement, { button: 0, pointerId: 1 });
    fireEvent.click(trigger as HTMLElement);
    await waitMs(50);
    expect(trigger?.getAttribute('aria-expanded')).toBe('true');

    const pageField = screen.getByTestId('page-field');
    fireEvent.pointerDown(pageField);
    pageField.focus();
    fireEvent.click(pageField);
    await waitMs(50);
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger);
  });

  it('leaves focus on a clicked field when popoverModal is false', async () => {
    installDomStubs();
    render(
      <>
        <Combobox
          popoverModal={false}
          options={OPTIONS}
          placeholder="Choose or search a participant…"
          searchPlaceholder="Search participants…"
          emptyListMessage="No participants found."
          allowEmptyChoice={false}
        />
        <input data-testid="page-field" />
      </>,
    );

    const trigger = document.querySelector('[role="combobox"]');
    expect(trigger).not.toBeNull();
    fireEvent.pointerDown(trigger as HTMLElement, { button: 0, pointerId: 1 });
    fireEvent.click(trigger as HTMLElement);
    await waitMs(50);
    expect(trigger?.getAttribute('aria-expanded')).toBe('true');

    const pageField = screen.getByTestId('page-field');
    fireEvent.pointerDown(pageField);
    pageField.focus();
    fireEvent.click(pageField);
    await waitMs(50);
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(pageField);
  });

  it('Shift+Tab closes the picker and leaves focus on the previous field', async () => {
    installDomStubs();
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Edit participants</DialogTitle>
          <DialogDescription>
            Who is on this quest, and what concrete outcomes each person owns
          </DialogDescription>
          <input data-testid="preceding-field" />
          <Combobox
            options={OPTIONS}
            placeholder="Choose or search a participant…"
            searchPlaceholder="Search participants…"
            emptyListMessage="No participants found."
            allowEmptyChoice={false}
          />
          <input data-testid="other-field" />
        </DialogContent>
      </Dialog>,
    );

    const trigger = document.querySelector('[role="combobox"]');
    expect(trigger).not.toBeNull();
    fireEvent.pointerDown(trigger as HTMLElement, { button: 0, pointerId: 1 });
    fireEvent.click(trigger as HTMLElement);
    await waitMs(50);
    const input = searchInput();
    expect(input).not.toBeNull();
    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(input as HTMLInputElement, {
      key: 'Tab',
      shiftKey: true,
    });
    await waitMs(50);
    expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(screen.getByTestId('preceding-field'));
  });
});
