// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  announceRsvp,
  RSVP_SET_EVENT,
  type RsvpChangeDetail,
} from '@hypha-platform/epics/rsvp';
import { connectRsvpPage } from '../connect-rsvp-page';

const PAGE = `
  <header data-rsvp-hero></header>
  <a id="live" href="#rsvp" data-rsvp-attendance="live"><b>Live</b></a>
  <button id="food" data-rsvp-option="topics:food"><b>Food</b></button>
  <svg><g id="dot" data-rsvp-option="topics:food"></g></svg>
  <p id="picks" data-rsvp-picks="topics" hidden><i data-rsvp-picks-list></i></p>
  <div id="bar" data-rsvp-reminder><button id="x" data-rsvp-dismiss></button></div>`;

const STATE: RsvpChangeDetail = {
  attendance: 'live',
  picks: {
    topics: [
      { id: 'food', label: 'Food' },
      { id: 'music', label: 'Music' },
    ],
  },
  editable: true,
  registered: false,
  organiser: false,
};

let root: ShadowRoot;
let form: HTMLElement;
let leave: AbortController;
let observed: (entries: object[]) => void;
const sent: unknown[] = [];
const onSet = (event: Event) => sent.push((event as CustomEvent).detail);
const at = (id: string) => root.getElementById(id)!;
const scroll = (target: Element | null, isIntersecting: boolean, bottom = -1) =>
  observed([{ target, isIntersecting, boundingClientRect: { bottom } }]);
const barShown = () =>
  at('bar').hasAttribute('data-rsvp-shown') && !at('bar').hasAttribute('inert');

beforeEach(() => {
  sent.length = 0;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: typeof observed) {
        observed = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const host = document.body.appendChild(document.createElement('div'));
  form = host.appendChild(document.createElement('div'));
  root = host.attachShadow({ mode: 'open' });
  root.innerHTML = PAGE;
  leave = new AbortController();
  window.addEventListener(RSVP_SET_EVENT, onSet);
  connectRsvpPage(root, form, leave.signal);
});
afterEach(() => {
  leave.abort();
  window.removeEventListener(RSVP_SET_EVENT, onSet);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('connectRsvpPage', () => {
  it('sends what was clicked to the form', () => {
    at('live').querySelector('b')!.click();
    at('food').querySelector('b')!.click();
    at('dot').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(sent).toEqual([
      { attendance: 'live' },
      { question: 'topics', option: 'food' },
    ]);
  });

  it('shows the answers of the form on the page', () => {
    announceRsvp(STATE);
    expect(at('food').getAttribute('aria-pressed')).toBe('true');
    expect(at('dot').hasAttribute('data-rsvp-on')).toBe(true);
    expect(at('dot').hasAttribute('aria-pressed')).toBe(false);
    expect(at('picks').hidden).toBe(false);
    expect(at('picks').textContent).toBe('Food, Music');
    announceRsvp({ ...STATE, picks: {}, editable: false });
    expect(at('food').getAttribute('aria-pressed')).toBe('false');
    expect(at('food').getAttribute('aria-disabled')).toBe('true');
    expect(at('picks').hidden).toBe(true);
  });

  it('shows the reminder between the first screen and the form', () => {
    const hero = root.querySelector('header');
    expect(barShown()).toBe(false);
    scroll(hero, false);
    expect(barShown()).toBe(true);
    scroll(form, true);
    expect(barShown()).toBe(false);
    scroll(form, false);
    scroll(hero, true);
    expect(barShown()).toBe(false);
  });

  it('stops reminding once closed, or with an RSVP', () => {
    scroll(root.querySelector('header'), false);
    announceRsvp({ ...STATE, registered: true });
    expect(barShown()).toBe(false);
    announceRsvp(STATE);
    expect(barShown()).toBe(true);
    at('x').click();
    expect(barShown()).toBe(false);
  });

  it('lets go when the page is left', () => {
    leave.abort();
    at('food').click();
    announceRsvp(STATE);
    expect(sent).toEqual([]);
    expect(at('food').hasAttribute('aria-pressed')).toBe(false);
  });
});
