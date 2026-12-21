// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignalUpvoteCellChrome } from '../../components/signal-upvote-cell';

afterEach(() => {
  cleanup();
});

describe('SignalUpvoteCellChrome', () => {
  it('lays the net figure between the arrows and toggles up and down', () => {
    const onVoteUp = vi.fn();
    const onVoteDown = vi.fn();
    const onFigureClick = vi.fn();
    const view = render(
      <SignalUpvoteCellChrome
        figure="-2"
        exactLabel="-2"
        figureLabel="Votes · -2"
        pressed
        direction="down"
        upLabel="Upvote"
        downLabel="Remove downvote"
        onVoteUp={onVoteUp}
        onVoteDown={onVoteDown}
        onFigureClick={onFigureClick}
      />,
    );

    const cell = view.getByTestId('signal-upvote-cell');
    const up = view.getByTestId('signal-vote-up');
    const figure = view.getByTestId('signal-upvote-figure');
    const down = view.getByTestId('signal-vote-down');
    expect(cell.getAttribute('aria-pressed')).toBe('true');
    expect(cell.getAttribute('title')).toBeNull();
    expect(figure.getAttribute('title')).toBe('-2');
    expect(up.getAttribute('title')).toBeNull();
    expect(down.getAttribute('title')).toBeNull();
    expect(cell.className).toContain('rounded-none');
    expect(cell.className).not.toContain('rounded-full');
    expect(cell.getAttribute('data-upvote-cell')).toBe('');
    expect(cell.textContent).not.toContain('Net');
    expect(up.compareDocumentPosition(figure)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(figure.compareDocumentPosition(down)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(figure.getAttribute('aria-label')).toBe('Votes · -2');
    expect(down.getAttribute('aria-pressed')).toBe('true');
    expect(up.getAttribute('aria-pressed')).toBe('false');
    expect(down.className).toContain('bg-accent-9');
    expect(down.className).not.toContain('error');
    expect(cell.className).toContain('border-accent-8');
    expect(cell.className).not.toContain('error');
    expect(figure.className).toContain('text-accent-11');
    expect(figure.className).not.toContain('error');
    expect(up.className).not.toContain('bg-accent-9');
    expect(up.getAttribute('aria-haspopup')).toBeNull();

    fireEvent.click(up);
    fireEvent.click(down);
    fireEvent.click(figure);
    expect(onVoteUp).toHaveBeenCalledTimes(1);
    expect(onVoteDown).toHaveBeenCalledTimes(1);
    expect(onFigureClick).toHaveBeenCalledTimes(1);
  });

  it('marks the arrows as dialogs when an allocation panel is attached', () => {
    const view = render(
      <SignalUpvoteCellChrome
        figure="4"
        exactLabel="4"
        pressed={false}
        allocationDirection="up"
        allocationPanel={<div>Allocate</div>}
        onVoteUp={() => undefined}
        onVoteDown={() => undefined}
      />,
    );
    expect(
      view.getByTestId('signal-vote-up').getAttribute('aria-haspopup'),
    ).toBe('dialog');
    expect(
      view.getByTestId('signal-vote-up').getAttribute('aria-expanded'),
    ).toBe('true');
    expect(
      view.getByTestId('signal-vote-down').getAttribute('aria-expanded'),
    ).toBe('false');
  });

  it('marks the arrows as dialogs when allocation is on without a desktop panel', () => {
    const view = render(
      <SignalUpvoteCellChrome
        figure="4"
        exactLabel="4"
        pressed={false}
        allocates
        allocationDirection="down"
        onVoteUp={() => undefined}
        onVoteDown={() => undefined}
      />,
    );
    expect(
      view.getByTestId('signal-vote-down').getAttribute('aria-haspopup'),
    ).toBe('dialog');
    expect(
      view.getByTestId('signal-vote-down').getAttribute('aria-expanded'),
    ).toBe('true');
    expect(
      view.getByTestId('signal-vote-up').getAttribute('aria-expanded'),
    ).toBe('false');
    expect(
      view.container.querySelector('[data-radix-popper-content-wrapper]'),
    ).toBeNull();
  });

  it('gives the stacked vote box room for compact token figures', () => {
    const view = render(
      <SignalUpvoteCellChrome
        layout="stack"
        figure="124.6K"
        exactLabel="124,600"
        pressed={false}
      />,
    );
    const cell = view.getByTestId('signal-upvote-cell');
    const figure = view.getByTestId('signal-upvote-figure');
    expect(cell.className).toContain('w-16');
    expect(cell.className).toContain('min-w-16');
    expect(cell.className).not.toContain('overflow-hidden');
    expect(figure.className).toContain('whitespace-nowrap');
    expect(figure.className).toContain('px-1');
    expect(figure.textContent).toBe('124.6K');
  });
});
