import {
  isAttendance,
  RSVP_CHANGE_EVENT,
  setRsvp,
  type RsvpChangeDetail,
} from '@hypha-platform/epics/rsvp';

/**
 * What a hosted page can do with the RSVP form, with attributes and no script:
 *
 *   <div data-hypha-rsvp></div>                   the form goes here
 *   <div data-hypha-rsvp-export></div>            optional: where the event's organisers get the link
 *                                                 to download the RSVPs. Empty for anyone else
 *   <a href="#rsvp" data-rsvp-attendance="live">  goes to the form with that choice set
 *                                                 (`live`, `recording` or `both`)
 *   <button data-rsvp-option="question:option">   ticks and unticks that answer. While ticked it has
 *                                                 `data-rsvp-on`, and a button also `aria-pressed`.
 *                                                 On another element it only shows the state
 *   <p data-rsvp-picks="question" hidden>         shown while that question has answers; their
 *     <span data-rsvp-picks-list></span></p>      labels go in the list
 *   <header data-rsvp-hero>                       the first screen
 *   <div data-rsvp-reminder>                      has `data-rsvp-shown` after the first screen, while
 *     <button data-rsvp-dismiss></button></div>   the form is out of sight and there is no RSVP yet.
 *                                                 The button closes it until the next visit
 *
 * Styles read the `data-rsvp-*` states. The form's look comes from `--rsvp-*` (`rsvp-form.css`), and
 * the event's title and dates from `{{event.*}}` (`fill-event-texts.ts`).
 */
export function connectRsvpPage(
  root: ShadowRoot,
  form: HTMLElement,
  signal: AbortSignal,
): void {
  const all = (selector: string) =>
    Array.from(root.querySelectorAll<HTMLElement>(selector));

  root.addEventListener(
    'click',
    (event) => {
      const target = event.target as Element;
      const attendance = target
        .closest('[data-rsvp-attendance]')
        ?.getAttribute('data-rsvp-attendance');
      if (isAttendance(attendance)) setRsvp({ attendance });
      const [question, option] =
        target
          .closest('button[data-rsvp-option]')
          ?.getAttribute('data-rsvp-option')
          ?.split(':') ?? [];
      if (question && option) setRsvp({ question, option });
    },
    { signal },
  );

  const reminders = all('[data-rsvp-reminder]').map((element) => {
    const reminder = { element, dismissed: false };
    element.querySelector('[data-rsvp-dismiss]')?.addEventListener(
      'click',
      () => {
        reminder.dismissed = true;
        showReminders();
      },
      { signal },
    );
    return reminder;
  });
  const hero = root.querySelector('[data-rsvp-hero]');
  let pastHero = !hero;
  let formInSight = false;
  let registered = false;
  function showReminders() {
    const wanted = pastHero && !formInSight && !registered;
    for (const { element, dismissed } of reminders) {
      const shown = wanted && !dismissed;
      element.toggleAttribute('data-rsvp-shown', shown);
      // Out of sight is also out of the keyboard's way.
      element.toggleAttribute('inert', !shown);
    }
  }
  showReminders();
  if (reminders.length > 0 && typeof IntersectionObserver !== 'undefined') {
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting, boundingClientRect } of entries) {
        if (target === form) formInSight = isIntersecting;
        else pastHero = !isIntersecting && boundingClientRect.bottom <= 0;
      }
      showReminders();
    });
    observer.observe(form);
    if (hero) observer.observe(hero);
    signal.addEventListener('abort', () => observer.disconnect());
  }

  window.addEventListener(
    RSVP_CHANGE_EVENT,
    (event) => {
      const { picks, editable, ...now } = (
        event as CustomEvent<RsvpChangeDetail>
      ).detail;
      registered = now.registered;
      showReminders();
      for (const element of all('[data-rsvp-option]')) {
        const [question = '', option] = element
          .getAttribute('data-rsvp-option')!
          .split(':');
        const on = Boolean(picks[question]?.some(({ id }) => id === option));
        element.toggleAttribute('data-rsvp-on', on);
        if (element instanceof HTMLButtonElement) {
          element.setAttribute('aria-pressed', String(on));
          element.setAttribute('aria-disabled', String(!editable));
        }
      }
      for (const element of all('[data-rsvp-picks]')) {
        const own = picks[element.getAttribute('data-rsvp-picks')!] ?? [];
        element.hidden = own.length === 0;
        const list = element.querySelector('[data-rsvp-picks-list]');
        if (list) list.textContent = own.map(({ label }) => label).join(', ');
      }
    },
    { signal },
  );
}
