import { describe, expect, it } from 'vitest';

import {
  COMPASS_CREATE_LIMITS,
  COMPASS_EDIT_LIMITS,
  CORE_CONTRIBUTOR_UPDATE_LIMITS,
  PIPELINE_CREATE_LIMITS,
  PIPELINE_EDIT_LIMITS,
  SIGNAL_CREATE_LIMITS,
  compassCreateRateKey,
  compassEditRateKey,
  coreContributorUpdateRateKey,
  pipelineCreateRateKey,
  pipelineEditRateKey,
  contentFingerprint,
  createMemoryWriteRateLimiter,
  normaliseForDuplicate,
  signalCreateRateKey,
} from '../write-guards';

describe('createMemoryWriteRateLimiter', () => {
  const clock = () => {
    let t = 1_000_000;
    return { now: () => t, advance: (ms: number) => (t += ms) };
  };

  it('allows up to the per-minute limit, then says when to retry', () => {
    const c = clock();
    const limiter = createMemoryWriteRateLimiter(SIGNAL_CREATE_LIMITS, c.now);
    for (let i = 0; i < 10; i++) expect(limiter.take('k').ok).toBe(true);
    const refused = limiter.take('k');
    expect(refused).toEqual({ ok: false, retryAfterSeconds: 60 });
    c.advance(30_000);
    expect(limiter.take('k')).toEqual({ ok: false, retryAfterSeconds: 30 });
    c.advance(30_000);
    expect(limiter.take('k').ok).toBe(true);
  });

  it('the hourly limit holds across minutes', () => {
    const c = clock();
    const limiter = createMemoryWriteRateLimiter(SIGNAL_CREATE_LIMITS, c.now);
    let allowed = 0;
    for (let minute = 0; minute < 12; minute++) {
      for (let i = 0; i < 10; i++) if (limiter.take('k').ok) allowed++;
      c.advance(60_000);
    }
    expect(allowed).toBe(100);
    const refused = limiter.take('k');
    expect(refused.ok).toBe(false);
  });

  it('a refused write spends nothing in the other window', () => {
    const c = clock();
    const limiter = createMemoryWriteRateLimiter(
      [
        { limit: 1, windowMs: 60_000 },
        { limit: 2, windowMs: 3_600_000 },
      ],
      c.now,
    );
    expect(limiter.take('k').ok).toBe(true);
    expect(limiter.take('k').ok).toBe(false); // minute full; the hour must not count it
    c.advance(60_000);
    expect(limiter.take('k').ok).toBe(true);
  });

  it('keys are independent', () => {
    const limiter = createMemoryWriteRateLimiter(
      [{ limit: 1, windowMs: 60_000 }],
      clock().now,
    );
    expect(limiter.take(signalCreateRateKey('c', 1)).ok).toBe(true);
    expect(limiter.take(signalCreateRateKey('c', 2)).ok).toBe(true);
    expect(limiter.take(signalCreateRateKey('c', 1)).ok).toBe(false);
  });
});

describe('Compass rate keys', () => {
  it('create and edit budgets are independent, per channel and person', () => {
    const create = createMemoryWriteRateLimiter(
      [{ limit: 1, windowMs: 60_000 }],
      () => 1_000_000,
    );
    expect(create.take(compassCreateRateKey('c', 1)).ok).toBe(true);
    expect(create.take(compassCreateRateKey('c', 1)).ok).toBe(false);
    expect(create.take(compassCreateRateKey('c', 2)).ok).toBe(true);
    expect(create.take(compassEditRateKey('c', 1)).ok).toBe(true);
    expect(COMPASS_CREATE_LIMITS[0]).toEqual({
      limit: 10,
      windowMs: 60_000,
    });
    expect(COMPASS_EDIT_LIMITS[0]).toEqual({
      limit: 30,
      windowMs: 60_000,
    });
  });
});

describe('Pipeline rate keys', () => {
  it('create and edit budgets are independent, per channel and person', () => {
    const create = createMemoryWriteRateLimiter(
      [{ limit: 1, windowMs: 60_000 }],
      () => 1_000_000,
    );
    expect(create.take(pipelineCreateRateKey('c', 1)).ok).toBe(true);
    expect(create.take(pipelineCreateRateKey('c', 1)).ok).toBe(false);
    expect(create.take(pipelineCreateRateKey('c', 2)).ok).toBe(true);
    expect(create.take(pipelineEditRateKey('c', 1)).ok).toBe(true);
    expect(PIPELINE_CREATE_LIMITS[0]).toEqual({
      limit: 10,
      windowMs: 60_000,
    });
    expect(PIPELINE_EDIT_LIMITS[0]).toEqual({
      limit: 30,
      windowMs: 60_000,
    });
  });
});

describe('Core contributor update rate keys', () => {
  it('are per channel and person', () => {
    const limiter = createMemoryWriteRateLimiter(
      [{ limit: 1, windowMs: 60_000 }],
      () => 1_000_000,
    );
    expect(limiter.take(coreContributorUpdateRateKey('c', 1)).ok).toBe(true);
    expect(limiter.take(coreContributorUpdateRateKey('c', 1)).ok).toBe(false);
    expect(limiter.take(coreContributorUpdateRateKey('c', 2)).ok).toBe(true);
    expect(CORE_CONTRIBUTOR_UPDATE_LIMITS[0]).toEqual({
      limit: 10,
      windowMs: 60_000,
    });
  });
});

describe('duplicate fingerprint', () => {
  const base = {
    personId: 1,
    spaceId: 2,
    clientId: 'c',
    title: 'Water shortage',
    description: 'The well  is\n dry.',
  };

  it('ignores case, surrounding and repeated whitespace', () => {
    expect(normaliseForDuplicate('  The well  is\n dry. ')).toBe(
      'the well is dry.',
    );
    expect(
      contentFingerprint({
        ...base,
        title: ' water SHORTAGE ',
        description: 'the well is dry.',
      }),
    ).toBe(contentFingerprint(base));
  });

  it('differs per person, space, client and content', () => {
    const fp = contentFingerprint(base);
    expect(contentFingerprint({ ...base, personId: 9 })).not.toBe(fp);
    expect(contentFingerprint({ ...base, spaceId: 9 })).not.toBe(fp);
    expect(contentFingerprint({ ...base, clientId: 'other' })).not.toBe(fp);
    expect(contentFingerprint({ ...base, title: 'Other' })).not.toBe(fp);
    expect(contentFingerprint({ ...base, description: 'x' })).not.toBe(fp);
  });
});
