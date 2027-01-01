import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';

/**
 * The RSVP on a real Postgres (#3086): one row per account, what a repeat keeps and replaces,
 * and the link to a profile made later are SQL, so the unit tests cannot check them.
 *
 * Runs only when RSVP_TEST_DATABASE_URL is set: a throwaway database of its own that has run the
 * migrations, never a shared, preview or production one. It empties the RSVP tables and removes
 * its own people and space (slugs prefixed `rsvp-test-`).
 */
vi.mock('server-only', () => ({}));
/** What else happens, once, while a save waits for the email lookup. */
const lookup = vi.hoisted(() => ({
  during: null as (() => Promise<unknown>) | null,
}));
vi.mock('../../../common/server/privy-verified-email', () => ({
  findPrivyVerifiedEmail: async (sub: string) => {
    const { during } = lookup;
    lookup.during = null;
    await during?.();
    // `wallet`: a sign-in without an address.
    const email = sub.includes('wallet')
      ? null
      : `${sub}@verified.example.test`;
    return { ok: true, email };
  },
}));
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });

import { sendDueRsvpEmail, type RsvpEmail } from '../emails';
import {
  openRsvpEmailLink,
  setMyRsvpEmail,
  type RsvpEmailLink,
} from '../email-choice';
import { getRsvpExport } from '../export';
import { claimRsvpEmail, releaseRsvpEmail } from '../mutations';
import { findRsvpRegistration } from '../queries';
import {
  getMyRsvp,
  getPublicRsvpEvent,
  joinMyRsvpLive,
  saveMyRsvp,
} from '../rsvp';

const TEST_DB_URL = process.env.RSVP_TEST_DATABASE_URL;
const JOIN_URL = 'https://meet.example.com/join-link-sentinel';
const form = {
  defaultLang: 'en',
  questions: [
    { key: 'journey', type: 'scale', min: 0, max: 10 },
    { key: 'why_here', type: 'text', maxLength: 500 },
  ],
  texts: {
    en: {
      title: 'Episode',
      participantsConsent: 'Share my first name.',
      questions: { journey: { label: 'Journey' }, why_here: { label: 'Why' } },
    },
    pt: {
      title: 'Episódio',
      participantsConsent: 'Partilhar o meu nome.',
      questions: {
        journey: { label: 'Percurso' },
        why_here: { label: 'Porquê' },
      },
    },
  },
};
const body = { firstName: 'Guest', lastName: 'Example', attendance: 'live' };

describe.skipIf(!TEST_DB_URL)('webinar RSVP (database)', () => {
  let pool: Pool;
  let ctx: { db: never };

  const cleanUp = async () => {
    await pool.query(
      'TRUNCATE rsvp_registrations, rsvp_events, referral_codes RESTART IDENTITY',
    );
    await pool.query(`DELETE FROM people WHERE sub LIKE 'rsvp-test-%'`);
    await pool.query(`DELETE FROM spaces WHERE slug = 'rsvp-test-space'`);
  };

  beforeAll(() => {
    vi.stubEnv('PERSONAL_DATA_ENCRYPTION_KEY', 'a1'.repeat(32));
    vi.stubEnv('INTERNAL_JWT_SECRET', 'test-secret-at-least-32-bytes-long!!');
    vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.example.test');
    pool = new Pool({ connectionString: TEST_DB_URL });
    ctx = { db: drizzle(pool) as never };
  });
  afterAll(async () => {
    await cleanUp();
    await pool.end();
    vi.unstubAllEnvs();
  });
  beforeEach(async () => {
    await cleanUp();
    await pool.query(
      `INSERT INTO spaces (slug, title, description)
       VALUES ('rsvp-test-space', 'RSVP test', 'RSVP test')`,
    );
    await addEvent('episode');
  });

  const addEvent = (slug: string) =>
    pool.query(
      `INSERT INTO rsvp_events
         (slug, space_id, title, starts_at, ends_at, time_zone, join_url, status, form)
       SELECT $1, id, 'Episode', now() + interval '1 day', now() + interval '2 days',
         'Europe/Lisbon', $2, 'open', $3 FROM spaces WHERE slug = 'rsvp-test-space'`,
      [slug, JOIN_URL, JSON.stringify(form)],
    );
  const addPerson = async (
    name: string,
    nickname = name,
    createdAt = 'now()',
  ) => {
    const { rows } = await pool.query(
      `INSERT INTO people (sub, slug, name, surname, nickname, created_at)
       VALUES ($1, $1, $2, 'Test', $3, ${createdAt}) RETURNING id`,
      [`rsvp-test-${name}`, name, nickname],
    );
    return rows[0].id as number;
  };
  /** As the page does: the version of the form comes from the event read. */
  const currentVersion = async (eventSlug: string) =>
    valueOf(await getPublicRsvpEvent({ eventSlug, langs: [] }, ctx))
      .formVersion;
  const save = async (name: string, over: object = {}, eventSlug = 'episode') =>
    valueOf(
      await saveMyRsvp(
        {
          eventSlug,
          sub: `rsvp-test-${name}`,
          body: {
            formVersion: await currentVersion(eventSlug),
            ...body,
            ...over,
          },
        },
        ctx,
      ),
    );
  const mine = async (name: string) =>
    valueOf(
      await getMyRsvp({ eventSlug: 'episode', sub: `rsvp-test-${name}` }, ctx),
    );
  const valueOf = <T>(
    result: { ok: true; value: T } | { ok: false; error: string },
  ) => {
    if (!result.ok) throw new Error(result.error);
    return result.value;
  };
  const rowsOf = async (name: string) =>
    (
      await pool.query(
        'SELECT * FROM rsvp_registrations WHERE sub = $1 ORDER BY event_id',
        [`rsvp-test-${name}`],
      )
    ).rows;

  it('keeps a guest without a profile, then completes every RSVP of theirs', async () => {
    await addEvent('episode-2');
    await save('new', { email: 'sent@example.test' });
    await save('new', {}, 'episode-2');
    expect(await rowsOf('new')).toMatchObject([
      {
        person_id: null,
        created_account: false,
        email: expect.stringMatching(/^v1\./),
        email_source: 'account',
      },
      { person_id: null },
    ]);
    expect((await mine('new')).registration?.email).toBe(
      'rsvp-test-new@verified.example.test',
    );

    const personId = await addPerson('new');
    expect(await mine('new')).toMatchObject({
      hasProfile: true,
      inviteCode: 'new',
      joinUrl: JOIN_URL,
    });
    expect(await rowsOf('new')).toMatchObject([
      { person_id: personId, created_account: true },
      { person_id: personId, created_account: true },
    ]);
  });

  it('saves a guest who gives only a first name', async () => {
    await save('short', { lastName: undefined });
    expect(await rowsOf('short')).toMatchObject([
      { first_name: 'Guest', last_name: null },
    ]);
  });

  it('completes the row on a repeat RSVP too', async () => {
    await save('late');
    const personId = await addPerson('late');
    await save('late');
    expect(await rowsOf('late')).toMatchObject([
      { person_id: personId, created_account: true },
    ]);
  });

  it('completes earlier RSVPs from a first RSVP to another event', async () => {
    await addEvent('episode-2');
    await save('next');
    const personId = await addPerson('next');
    await save(
      'next',
      { utm: { campaign: 'x'.repeat(199) + '🌱' } },
      'episode-2',
    );
    expect(await rowsOf('next')).toMatchObject([
      { person_id: personId, created_account: true },
      { person_id: personId, created_account: false },
    ]);
  });

  it('does not count a profile that is older than the RSVP as created by it', async () => {
    await addPerson('member');
    await save('member');
    expect(await rowsOf('member')).toMatchObject([{ created_account: false }]);

    await save('old');
    await addPerson('old', 'old', `now() - interval '1 day'`);
    await mine('old');
    expect(await rowsOf('old')).toMatchObject([{ created_account: false }]);
  });

  it('leaves one row after simultaneous first RSVPs', async () => {
    await addPerson('twice');
    const results = await Promise.all(
      Array.from({ length: 6 }, () => save('twice')),
    );
    expect(await rowsOf('twice')).toHaveLength(1);
    expect(new Set(results.map((result) => result.inviteCode))).toEqual(
      new Set(['twice']),
    );
  });

  it('replaces the answers on a repeat, and keeps the first time of a consent', async () => {
    await save('guest', {
      contactConsent: true,
      participantsConsent: true,
      answers: { journey: 3, why_here: 'first' },
    });
    const [first] = await rowsOf('guest');
    expect(first.participants_consent_at).not.toBeNull();
    await save('guest', {
      attendance: 'recording',
      lang: 'pt',
      contactConsent: true,
      answers: { journey: 4 },
    });
    const [second] = await rowsOf('guest');
    expect(second).toMatchObject({
      id: first.id,
      created_at: first.created_at,
      attendance: 'recording',
      lang: 'pt',
      answers: { journey: 4 },
      contact_consent_at: first.contact_consent_at,
      participants_consent_at: null,
    });
    expect(second.contact_consent_at).not.toBeNull();
  });

  it('joins live without touching anything else, and only from the recording', async () => {
    const join = async (name: string) =>
      valueOf(
        await joinMyRsvpLive(
          {
            eventSlug: 'episode',
            sub: `rsvp-test-${name}`,
            body: { attendance: 'both' },
          },
          ctx,
        ),
      );
    await save('guest', {
      attendance: 'recording',
      contactConsent: true,
      participantsConsent: true,
      answers: { journey: 3 },
      ref: 'nobody',
    });
    await save('live');
    await save('other', { attendance: 'recording' });
    const [before] = await rowsOf('guest');
    expect((await join('guest')).registration?.attendance).toBe('both');
    const [after] = await rowsOf('guest');
    expect(after).toEqual({
      ...before,
      attendance: 'both',
      updated_at: after.updated_at,
    });
    expect((await join('live')).registration?.attendance).toBe('live');
    expect(await rowsOf('other')).toMatchObject([{ attendance: 'recording' }]);
  });

  it('does not join live when the event ends while it waits for the row', async () => {
    const join = (name: string) =>
      joinMyRsvpLive(
        {
          eventSlug: 'episode',
          sub: `rsvp-test-${name}`,
          body: { attendance: 'both' },
        },
        ctx,
      );
    expect(await join('nobody')).toEqual({
      ok: false,
      error: 'not_registered',
    });
    await save('guest', { attendance: 'recording' });
    const [before] = await rowsOf('guest');
    const endsAt = new Date(Date.now() + 5_000);
    await pool.query(
      `UPDATE rsvp_events SET starts_at = $1::timestamptz - interval '1 hour', ends_at = $1`,
      [endsAt],
    );
    const other = await pool.connect();
    try {
      await other.query('BEGIN');
      await other.query(
        `SELECT 1 FROM rsvp_registrations WHERE sub = 'rsvp-test-guest' FOR UPDATE`,
      );
      const waiting = join('guest');
      await new Promise((done) =>
        setTimeout(done, endsAt.getTime() - Date.now() + 500),
      );
      await other.query('COMMIT');
      expect(await waiting).toEqual({ ok: false, error: 'event_ended' });
    } finally {
      other.release();
    }
    expect(await rowsOf('guest')).toEqual([before]);
  });

  it('keeps the first referrer and UTM values on later edits', async () => {
    const [ada, bob] = [await addPerson('ada'), await addPerson('bob')];
    await save('ada');
    await save('bob');

    await save('guest', { ref: 'nobody', utm: { source: 'first' } });
    expect(await rowsOf('guest')).toMatchObject([
      { raw_ref: 'nobody', referrer_person_id: null },
    ]);
    await save('guest', { ref: ' ADA ', utm: { source: 'second' } });
    const kept = { raw_ref: 'ADA', referrer_person_id: ada };
    expect(await rowsOf('guest')).toMatchObject([kept]);
    for (const ref of ['bob', 'nobody', undefined]) {
      await save('guest', { ref });
      expect(await rowsOf('guest')).toMatchObject([
        { ...kept, utm: { source: 'first' } },
      ]);
    }
    expect(bob).not.toBe(ada);
  });

  it('removes a referrer who turns out to be the person themself', async () => {
    const ada = await addPerson('ada');
    await save('ada');
    await save('other', { ref: 'ada' });
    expect(await rowsOf('other')).toMatchObject([{ referrer_person_id: ada }]);

    // The account is attached to the existing profile afterwards.
    await pool.query('UPDATE people SET sub = $1 WHERE id = $2', [
      'rsvp-test-other',
      ada,
    ]);
    await mine('other');
    expect(await rowsOf('other')).toMatchObject([
      { person_id: ada, raw_ref: 'ada', referrer_person_id: null },
    ]);
  });

  it('names nobody as their own referrer, also with a profile made during the save', async () => {
    const ada = await addPerson('ada');
    await save('ada', { ref: 'ada' });
    await save('ada', { ref: 'ada' });
    expect(await rowsOf('ada')).toMatchObject([
      { person_id: ada, raw_ref: 'ada', referrer_person_id: null },
    ]);

    await addEvent('episode-2');
    lookup.during = async () => {
      await addPerson('eve');
      await save('eve', {}, 'episode-2');
    };
    await save('eve', { ref: 'eve' });
    expect((await rowsOf('eve'))[0]).toMatchObject({
      raw_ref: 'eve',
      referrer_person_id: null,
    });
  });

  it.each([
    ['closes', `status = 'closed'`, 'rsvp_closed'],
    [
      'loses a question',
      `form = form #- '{questions,1}' #- '{texts,en,questions,why_here}' #- '{texts,pt,questions,why_here}'`,
      'form_changed',
    ],
    [
      'gets a shorter text limit',
      `form = jsonb_set(form, '{questions,1,maxLength}', '2')`,
      'form_changed',
    ],
  ])(
    'saves no first RSVP when the event %s during it',
    async (_name, change, error) => {
      lookup.during = () => pool.query(`UPDATE rsvp_events SET ${change}`);
      expect(
        await saveMyRsvp(
          {
            eventSlug: 'episode',
            sub: 'rsvp-test-guest',
            body: {
              formVersion: await currentVersion('episode'),
              ...body,
              answers: { why_here: 'to learn' },
            },
          },
          ctx,
        ),
      ).toMatchObject({ ok: false, error });
      expect(await rowsOf('guest')).toEqual([]);
    },
  );

  it('saves against the new version when the change still fits the answers', async () => {
    lookup.during = () => pool.query(`UPDATE rsvp_events SET title = 'New'`);
    await save('guest', { answers: { journey: 3 } });
    expect(await rowsOf('guest')).toMatchObject([{ answers: { journey: 3 } }]);
  });

  it('gives people with the same nickname different codes that survive a rename', async () => {
    await addPerson('one', 'Same');
    await addPerson('two', 'same');
    expect((await save('one')).inviteCode).toBe('same');
    expect((await save('two')).inviteCode).toBe('same-2');
    await pool.query(
      `UPDATE people SET nickname = 'other' WHERE sub = 'rsvp-test-one'`,
    );
    expect((await mine('one')).inviteCode).toBe('same');
  });

  it("does not show another account's RSVP", async () => {
    await save('guest');
    expect(await mine('stranger')).toEqual({
      hasProfile: false,
      isOrganiser: false,
      registration: null,
      joinUrl: null,
      calendar: null,
      inviteCode: null,
    });
  });

  it('exports the RSVPs of one event to its organisers only', async () => {
    const boss = await addPerson('boss');
    await addPerson('old', 'old', "now() - interval '1 day'");
    await addEvent('episode-2');
    await pool.query(
      `UPDATE rsvp_events SET organiser_person_ids = $1 WHERE slug = 'episode'`,
      [[boss]],
    );
    await save('boss');
    await save('old', { ref: 'boss', answers: { why_here: '=1' } });
    await save('fresh');
    await save('none');
    await save('elsewhere', {}, 'episode-2');
    // A profile made after the RSVP, by a guest who has not come back.
    await addPerson('fresh');

    const run = (name: string, eventSlug = 'episode') =>
      getRsvpExport({ eventSlug, sub: `rsvp-test-${name}` }, ctx);
    const { csv, rows } = valueOf(await run('boss'));
    expect(rows).toBe(4);
    const [, ...lines] = csv.trim().split('\r\n');
    const cells = lines.map((line) => line.slice(1, -1).split('","'));
    expect(cells.map((row) => [row[2], row[6]])).toEqual([
      ['rsvp-test-boss@verified.example.test', 'existing'],
      ['rsvp-test-old@verified.example.test', 'existing'],
      ['rsvp-test-fresh@verified.example.test', 'new'],
      ['rsvp-test-none@verified.example.test', 'no profile yet'],
    ]);
    expect(cells[1]).toContain("'=1");
    expect(cells[1]).toContain('boss');

    const refused = { ok: false, error: 'not_organiser' };
    expect(await run('boss', 'episode-2')).toEqual(refused);
    expect(await run('old')).toEqual(refused);
    expect(await run('none')).toEqual(refused);
  });

  describe('the emails', () => {
    const sent: RsvpEmail[] = [];
    const deliver = async (email: RsvpEmail) => {
      sent.push(email);
    };
    const email = (name = 'guest', send = deliver) =>
      sendDueRsvpEmail(
        { eventSlug: 'episode', sub: `rsvp-test-${name}` },
        send,
        ctx,
      );
    const kinds = () => sent.map(({ kind, joinUrl }) => [kind, joinUrl]);
    beforeEach(() => {
      sent.length = 0;
    });

    it('confirms once, also to two requests at once and after a change', async () => {
      await save('guest');
      await Promise.all([email(), email(), email()]);
      await save('guest', { attendance: 'both' });
      await email();
      expect(kinds()).toEqual([['confirmation', JOIN_URL]]);
      expect(await rowsOf('guest')).toMatchObject([
        {
          confirmation_sent_at: expect.any(Date),
          join_link_sent_at: expect.any(Date),
        },
      ]);
    });

    it('sends the link once to a guest who switches to live, however often', async () => {
      await save('guest', { attendance: 'recording' });
      await email();
      await joinMyRsvpLive(
        {
          eventSlug: 'episode',
          sub: 'rsvp-test-guest',
          body: { attendance: 'both' },
        },
        ctx,
      );
      await Promise.all([email(), email()]);
      await save('guest', { attendance: 'recording' });
      await email();
      await save('guest', { attendance: 'live' });
      await email();
      expect(kinds()).toEqual([
        ['confirmation', null],
        ['join_link', JOIN_URL],
      ]);
    });

    it('tries again on the next request after a failure', async () => {
      await save('guest');
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      await email('guest', async () => {
        throw new Error('refused');
      });
      log.mockRestore();
      expect(await rowsOf('guest')).toMatchObject([
        { confirmation_sent_at: null, join_link_sent_at: null },
      ]);
      await email();
      expect(kinds()).toEqual([['confirmation', JOIN_URL]]);
    });

    it('keeps the link’s own mark when a later email of it fails', async () => {
      await save('guest', { attendance: 'recording' });
      await email();
      await save('guest', { attendance: 'live' });
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      await email('guest', async () => {
        throw new Error('refused');
      });
      log.mockRestore();
      expect(await rowsOf('guest')).toMatchObject([
        { confirmation_sent_at: expect.any(Date), join_link_sent_at: null },
      ]);
    });

    it('keeps the mark of a link already sent when a later confirmation fails', async () => {
      await save('guest');
      const [{ id }] = await rowsOf('guest');
      const linkSentAt = new Date('2026-01-01T10:00:00.123Z');
      await pool.query(
        'UPDATE rsvp_registrations SET join_link_sent_at = $1 WHERE id = $2',
        [linkSentAt, id],
      );
      const claim = {
        registration: {
          id,
          attendance: 'live' as const,
          email: 'rsvp-test-guest@verified.example.test',
          emailSource: 'account' as const,
          emailConfirmedAt: null,
        },
        kind: 'confirmation' as const,
        hasJoinLink: true,
        at: new Date('2026-01-01T11:00:00.456Z'),
      };
      expect(await claimRsvpEmail(claim, ctx)).toBe(true);
      expect(await rowsOf('guest')).toMatchObject([
        { confirmation_sent_at: claim.at, join_link_sent_at: linkSentAt },
      ]);
      await releaseRsvpEmail(claim, ctx);
      expect(await rowsOf('guest')).toMatchObject([
        { confirmation_sent_at: null, join_link_sent_at: linkSentAt },
      ]);
    });

    it('sends the right email when the guest switches while it is being prepared', async () => {
      await save('guest', { attendance: 'recording' });
      const row = (await rowsOf('guest'))[0];
      await save('guest', { attendance: 'live' });
      // As read before the switch.
      expect(
        await claimRsvpEmail(
          {
            registration: {
              id: row.id,
              attendance: 'recording',
              email: 'rsvp-test-guest@verified.example.test',
              emailSource: 'account',
              emailConfirmedAt: null,
            },
            kind: 'confirmation',
            hasJoinLink: false,
            at: new Date(),
          },
          ctx,
        ),
      ).toBe(false);
      await email();
      expect(kinds()).toEqual([['confirmation', JOIN_URL]]);
    });
  });

  describe('another email', () => {
    const OTHER = 'other@example.test';
    const links: RsvpEmailLink[] = [];
    const sent: RsvpEmail[] = [];
    const choose = (name: string, body: object) =>
      setMyRsvpEmail(
        { eventSlug: 'episode', sub: `rsvp-test-${name}`, body },
        {
          takeSlot: async () => true,
          send: async (link) => void links.push(link),
        },
        ctx,
      );
    const open = (token: string, confirm = true) =>
      openRsvpEmailLink({ token, lang: 'en', confirm }, ctx);
    const deliver = (name = 'guest') =>
      sendDueRsvpEmail(
        { eventSlug: 'episode', sub: `rsvp-test-${name}` },
        async (email) => void sent.push(email),
        ctx,
      );
    /** As if the last link was sent more than a minute ago. */
    const aMinuteLater = () =>
      pool.query(
        `UPDATE rsvp_registrations SET email_link_sent_at = email_link_sent_at - interval '61 seconds'`,
      );
    beforeEach(() => {
      links.length = 0;
      sent.length = 0;
    });

    it.each(['guest', 'wallet'])(
      'gets nothing until it is confirmed, then the event email (%s)',
      async (name) => {
        const saved = await save(name, { emailChoice: 'other' });
        expect(saved).toMatchObject({
          joinUrl: JOIN_URL,
          registration: { email: null, emailStatus: 'none' },
        });
        expect(valueOf(await choose(name, { email: OTHER }))).toMatchObject({
          joinUrl: JOIN_URL,
          registration: { email: null, emailStatus: 'waiting' },
        });
        await deliver(name);
        expect(sent).toEqual([]);
        // Nowhere in the row until then.
        expect(JSON.stringify(await rowsOf(name))).not.toContain('other@');

        const [{ token }] = links as [RsvpEmailLink];
        expect(await open(token, false)).toMatchObject({ state: 'ready' });
        expect((await mine(name)).registration?.emailStatus).toBe('waiting');
        expect(await open(token)).toMatchObject({ state: 'done' });
        expect((await mine(name)).registration).toMatchObject({
          email: OTHER,
          emailStatus: 'confirmed',
        });
        expect((await rowsOf(name))[0].email).toMatch(/^v1\./);
        await Promise.all([deliver(name), deliver(name)]);
        expect(sent.map(({ to, kind }) => [to, kind])).toEqual([
          [OTHER, 'confirmation'],
        ]);
        // Used again: still fine, and nothing more is sent.
        expect(await open(token)).toMatchObject({ state: 'done' });
        await deliver(name);
        expect(sent).toHaveLength(1);
      },
    );

    it('confirms once for two presses at once', async () => {
      await save('guest');
      await choose('guest', { email: OTHER });
      const { token } = links[0]!;
      const both = await Promise.all([open(token), open(token)]);
      expect(both).toMatchObject([{ state: 'done' }, { state: 'done' }]);
    });

    it('leaves the last address at once, and sends to the new one again', async () => {
      await save('guest');
      await deliver();
      await choose('guest', { email: OTHER });
      expect((await mine('guest')).registration?.email).toBeNull();
      await save('guest', { attendance: 'both' });
      expect((await mine('guest')).registration?.emailStatus).toBe('waiting');
      await open(links[0]!.token);
      await deliver();
      expect(sent.map(({ to }) => to)).toEqual([
        'rsvp-test-guest@verified.example.test',
        OTHER,
      ]);
      // An edit that does not mention the email keeps it.
      await save('guest', { attendance: 'live' });
      expect((await mine('guest')).registration?.email).toBe(OTHER);
    });

    it.each([
      ['with the button', () => choose('guest', { use: 'account' })],
      ['on the form', () => save('guest', { emailChoice: 'account' })],
    ])(
      'goes back to the account’s %s, and the link stops',
      async (_how, back) => {
        await save('guest');
        await choose('guest', { email: OTHER });
        await back();
        expect((await mine('guest')).registration).toMatchObject({
          email: 'rsvp-test-guest@verified.example.test',
          emailStatus: 'account',
        });
        expect(await open(links[0]!.token)).toEqual({
          ok: false,
          reason: 'invalid',
        });
      },
    );

    it('has one working link, for its own RSVP', async () => {
      await save('guest');
      await save('friend');
      await choose('friend', { email: OTHER });
      await choose('guest', { email: OTHER });
      await aMinuteLater();
      await choose('guest', { email: 'second@example.test' });
      const [friends, first, second] = links as [
        RsvpEmailLink,
        RsvpEmailLink,
        RsvpEmailLink,
      ];
      expect((await open(first.token)).ok).toBe(false);
      await open(friends.token);
      expect((await mine('guest')).registration?.emailStatus).toBe('waiting');
      expect((await open(second.token)).ok).toBe(true);
      expect((await mine('guest')).registration?.email).toBe(
        'second@example.test',
      );
    });

    it('sends one link a minute, also to requests at once, and ten in all', async () => {
      await save('guest');
      const burst = await Promise.all(
        Array.from({ length: 5 }, () => choose('guest', { email: OTHER })),
      );
      expect(burst.filter(({ ok }) => ok)).toHaveLength(1);
      expect(links).toHaveLength(1);
      for (let n = 1; n < 10; n += 1) {
        await aMinuteLater();
        expect((await choose('guest', { email: OTHER })).ok).toBe(true);
      }
      await aMinuteLater();
      expect(await choose('guest', { email: OTHER })).toEqual({
        ok: false,
        error: 'email_link_max',
      });
      expect(links).toHaveLength(10);
    });

    it('loses nothing when the new address is refused or its link is not sent', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      await save('guest');
      await choose('guest', { email: OTHER });
      await open(links[0]!.token);
      await deliver();
      await aMinuteLater();
      const [before] = await rowsOf('guest');
      await save('guest', { emailChoice: 'other' });
      expect(await choose('guest', { email: 'a..b@example.test' })).toEqual({
        ok: false,
        error: 'invalid_email',
      });
      // As often as they like: a link not sent does not count.
      for (let n = 0; n < 12; n += 1)
        expect(
          await setMyRsvpEmail(
            {
              eventSlug: 'episode',
              sub: 'rsvp-test-guest',
              body: { email: 'third@example.test' },
            },
            {
              takeSlot: async () => true,
              send: async () => {
                throw new Error('refused');
              },
            },
            ctx,
          ),
        ).toEqual({ ok: false, error: 'email_link_not_sent' });
      log.mockRestore();
      const [after] = await rowsOf('guest');
      expect(after).toEqual({ ...before, updated_at: after.updated_at });
      await deliver();
      expect(sent).toHaveLength(1);
    });

    it('keeps the account’s when it is chosen while another link is being sent', async () => {
      await save('guest');
      await deliver();
      let token = '';
      await setMyRsvpEmail(
        {
          eventSlug: 'episode',
          sub: 'rsvp-test-guest',
          body: { email: OTHER },
        },
        {
          takeSlot: async () => true,
          send: async (link) => {
            token = link.token;
            await choose('guest', { use: 'account' });
          },
        },
        ctx,
      );
      expect((await open(token)).ok).toBe(false);
      expect((await mine('guest')).registration?.emailStatus).toBe('account');
      // The same address: nothing is sent to it twice.
      await deliver();
      expect(sent).toHaveLength(1);
    });

    it('keeps a confirmed one when it is chosen again while another link is being sent', async () => {
      await save('guest');
      await choose('guest', { email: OTHER });
      await open(links[0]!.token);
      await deliver();
      await aMinuteLater();
      let token = '';
      await setMyRsvpEmail(
        {
          eventSlug: 'episode',
          sub: 'rsvp-test-guest',
          body: { email: 'third@example.test' },
        },
        {
          takeSlot: async () => true,
          send: async (link) => {
            token = link.token;
            await choose('guest', { email: OTHER });
          },
        },
        ctx,
      );
      expect((await open(token)).ok).toBe(false);
      expect((await mine('guest')).registration).toMatchObject({
        email: OTHER,
        emailStatus: 'confirmed',
      });
      await deliver();
      expect(sent).toHaveLength(1);
    });

    it('does not bring back a link that was stopped before a failed one', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      await save('guest');
      await choose('guest', { email: OTHER });
      await aMinuteLater();
      expect(
        await setMyRsvpEmail(
          {
            eventSlug: 'episode',
            sub: 'rsvp-test-guest',
            body: { email: 'third@example.test' },
          },
          {
            // After the RSVP was read, before the new link starts.
            takeSlot: async () => (
              await choose('guest', { use: 'account' }), true
            ),
            send: async () => {
              throw new Error('refused');
            },
          },
          ctx,
        ),
      ).toEqual({ ok: false, error: 'email_link_not_sent' });
      log.mockRestore();
      expect((await open(links[0]!.token)).ok).toBe(false);
      expect((await mine('guest')).registration?.emailStatus).toBe('account');
    });

    it('does not count a failed link when another address is chosen while it is being sent', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      await save('guest');
      await choose('guest', { email: OTHER });
      await aMinuteLater();
      const [before] = await rowsOf('guest');
      expect(
        await setMyRsvpEmail(
          {
            eventSlug: 'episode',
            sub: 'rsvp-test-guest',
            body: { email: 'third@example.test' },
          },
          {
            takeSlot: async () => true,
            send: async () => {
              await choose('guest', { use: 'account' });
              throw new Error('refused');
            },
          },
          ctx,
        ),
      ).toEqual({ ok: false, error: 'email_link_not_sent' });
      log.mockRestore();
      const [after] = await rowsOf('guest');
      expect(before.email_link_count).toBe(1);
      expect(after.email_link_count).toBe(1);
      // The choice made meanwhile stays, and the link before it stays stopped.
      expect(after.email_link_nonce).toBeNull();
      expect((await open(links[0]!.token)).ok).toBe(false);
      expect((await mine('guest')).registration?.emailStatus).toBe('account');
    });

    it('does not send to the account’s last address once it has a new one', async () => {
      await save('guest');
      const read = await findRsvpRegistration(
        {
          eventId: (await rowsOf('guest'))[0].event_id,
          sub: 'rsvp-test-guest',
        },
        ctx,
      );
      const claim = (email: string | null) =>
        claimRsvpEmail(
          {
            registration: { ...read!, email },
            kind: 'confirmation',
            hasJoinLink: true,
            at: new Date(),
          },
          ctx,
        );
      expect(await claim('last@example.test')).toBe(false);
      expect(await claim(read!.email)).toBe(true);
    });

    it('does not send to an address the guest has just left', async () => {
      await save('guest');
      const read = await findRsvpRegistration(
        {
          eventId: (await rowsOf('guest'))[0].event_id,
          sub: 'rsvp-test-guest',
        },
        ctx,
      );
      await choose('guest', { email: OTHER });
      expect(
        await claimRsvpEmail(
          {
            registration: read!,
            kind: 'confirmation',
            hasJoinLink: true,
            at: new Date(),
          },
          ctx,
        ),
      ).toBe(false);
    });

    it('counts a plain address from before as none, until the next save', async () => {
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      await save('guest');
      await pool.query(
        `UPDATE rsvp_registrations SET email = 'plain@example.test'`,
      );
      expect((await mine('guest')).registration).toMatchObject({
        email: null,
        emailStatus: 'none',
      });
      await deliver();
      expect(sent).toEqual([]);
      expect(JSON.stringify(log.mock.calls)).not.toContain('plain@');
      log.mockRestore();
      await save('guest');
      expect((await mine('guest')).registration?.emailStatus).toBe('account');
    });
  });

  it('opens no event without a form', async () => {
    await expect(
      pool.query('UPDATE rsvp_events SET form = NULL'),
    ).rejects.toThrow('rsvp_events_form_check');
    await expect(
      pool.query(`UPDATE rsvp_events SET status = 'draft', form = NULL`),
    ).resolves.toBeDefined();
  });

  it('has row level security on and no policies', async () => {
    const tables = ['referral_codes', 'rsvp_events', 'rsvp_registrations'];
    const { rows } = await pool.query(
      `SELECT c.relname, c.relrowsecurity,
         (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
       FROM pg_class c WHERE c.relname = ANY($1) ORDER BY c.relname`,
      [tables],
    );
    expect(rows).toEqual(
      tables.map((relname) => ({ relname, relrowsecurity: true, policies: 0 })),
    );
  });
});
