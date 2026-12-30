import { describe, expect, it } from 'vitest';
import { eventTimes } from '../event-time';

const event = {
  startsAt: new Date('2030-01-16T14:00:00Z'),
  timeZone: 'Europe/Lisbon',
};
/** Some versions of the language data use a narrow space before AM and PM. */
const times = (zone: string | null, locale = 'en') =>
  JSON.parse(
    JSON.stringify(eventTimes(event, zone, locale)).replace(/\u202f/g, ' '),
  );

describe('eventTimes', () => {
  it.each([
    ['is not known', null, null],
    ['shows the same', 'Europe/London', null],
    ['shows another time', 'America/New_York', '9:00 AM GMT-5'],
    ['shows another day', 'Australia/Sydney', 'Thu, Jan 17, 1:00 AM GMT+11'],
  ])('when the guest’s clock %s', (_name, zone, guest) => {
    expect(times(zone)).toEqual({
      event: 'Wed, Jan 16, 2030, 2:00 PM GMT+0',
      guest,
    });
  });

  it('is written in the language asked for', () => {
    expect(times('America/New_York', 'de')).toEqual({
      event: 'Mi., 16. Jan. 2030, 14:00 GMT+0',
      guest: '09:00 GMT-5',
    });
  });
});
