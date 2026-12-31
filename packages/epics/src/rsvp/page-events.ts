import {
  RSVP_ATTENDANCE_OPTIONS,
  type RsvpAttendanceOption,
} from '@hypha-platform/core/rsvp';

/**
 * How a page and the form talk: two events on `window`. A hosted page needs no script for it, its
 * `data-rsvp-*` attributes do (see `connect-rsvp-page.ts` in the web app).
 */

/** Page to form: choose how to attend, or tick and untick an option. */
export const RSVP_SET_EVENT = 'hypha-rsvp:set';
/** Form to page, after every change. */
export const RSVP_CHANGE_EVENT = 'hypha-rsvp:change';

export type RsvpSetDetail =
  | { attendance: RsvpAttendanceOption }
  | { question: string; option: string };

export type RsvpChangeDetail = {
  attendance: RsvpAttendanceOption;
  /** The options ticked, per question, with their labels. */
  picks: Record<string, { id: string; label: string }[]>;
  /** False when the form takes no input, such as after the RSVP is saved. */
  editable: boolean;
  /** The guest has an RSVP. */
  registered: boolean;
  /** The signed-in account is an organiser of the event. */
  organiser: boolean;
};

export const isAttendance = (value: unknown): value is RsvpAttendanceOption =>
  RSVP_ATTENDANCE_OPTIONS.includes(value as RsvpAttendanceOption);

export function setRsvp(detail: RsvpSetDetail): void {
  window.dispatchEvent(new CustomEvent(RSVP_SET_EVENT, { detail }));
}

export function announceRsvp(detail: RsvpChangeDetail): void {
  window.dispatchEvent(new CustomEvent(RSVP_CHANGE_EVENT, { detail }));
}
