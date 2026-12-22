import { describe, expect, it } from 'vitest';
import { fillEventTexts } from '../fill-event-texts';

const EVENT = {
  title: 'Q&A <live>',
  startsAt: '2030-01-16T14:00:00.000Z',
  endsAt: '2030-01-16T15:15:00.000Z',
  timeZone: 'Europe/London',
};
const fill = (html: string, lang = 'en') =>
  fillEventTexts(html, EVENT, lang).replace(/\s/g, ' ');

describe('fillEventTexts', () => {
  it('fills the title as text, the date and the length', () => {
    expect(fill('{{event.title}} · {{ event.date }} · {{event.minutes}}')).toBe(
      'Q&#38;A &#60;live&#62; · Wed, Jan 16 · 75',
    );
  });

  it('uses the language of the page', () => {
    expect(fill('{{event.date}}', 'fr')).toBe('mer. 16 janv.');
  });

  it('groups the places by the day it is there', () => {
    expect(
      fill(
        '{{event.schedule America/New_York=NYC,\n Asia/Kolkata=Delhi, Australia/Sydney=Sydney}}',
      ),
    ).toBe(
      '<div class="day"><b class="dl">Wed, Jan 16</b><span><b>9 AM</b> NYC</span><span><b>7:30 PM</b> Delhi</span></div>' +
        '<div class="day"><b class="dl">Thu, Jan 17</b><span><b>1 AM</b> Sydney</span></div>',
    );
  });

  it('refuses a name it does not know', () => {
    expect(() => fill('{{event.joinUrl}}')).toThrow('{{event.joinUrl}}');
  });
});
