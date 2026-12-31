import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
// Only the limiter pieces of core are needed; the real ones, without the whole server barrel.
vi.mock('@hypha-platform/core/server', async () => ({
  ...(await import('../../../../../packages/core/src/features/write-guards')),
  OPERATION_PREPARE_MINUTE: { limit: 10, windowMs: 60_000 },
}));

import {
  compassCommentWindows,
  compassCreateWindows,
  compassEditWindows,
  pipelineCreateWindows,
  pipelineEditWindows,
  proposalDraftWindows,
  createFirewallWriteRateLimiter,
  operationPrepareWindows,
  signalCommentWindows,
  signalCreateWindows,
  signalUpdateWindows,
  signalVoteWindows,
  type FirewallCheck,
  type FirewallWindow,
} from '../write-rate-limit';

const KEY = 'signals.create:7';
const MINUTE = { limit: 2, windowMs: 60_000 };
const HOUR = { limit: 3, windowMs: 3_600_000 };
const windows = (
  ...rules: [minuteRule: string | undefined, hourRule: string | undefined] | []
): FirewallWindow[] => {
  const [minuteRule, hourRule] =
    rules.length === 0 ? ['rule-minute', 'rule-hour'] : rules;
  return windowsOf(minuteRule, hourRule);
};
const windowsOf = (
  minuteRule: string | undefined,
  hourRule: string | undefined,
): FirewallWindow[] => [
  { name: 'signals-create-minute', ruleId: minuteRule, window: MINUTE },
  { name: 'signals-create-hour', ruleId: hourRule, window: HOUR },
];

const check = vi.fn<Parameters<FirewallCheck>, ReturnType<FirewallCheck>>();
const log = vi.fn();
const request = new Headers({
  host: 'app.example',
  'x-real-ip': '203.0.113.7',
  'x-forwarded-for': '203.0.113.7',
  authorization: 'Bearer secret-token',
  cookie: 'session=abc',
});
const deps = (over: Record<string, unknown> = {}) => ({
  check,
  requestHeaders: async () => request,
  production: true,
  log,
  now: () => 1_000_000,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  check.mockResolvedValue({ rateLimited: false });
});

describe('preparing app operations', () => {
  it('two instances share the minute through the firewall rule', async () => {
    const env = { WRITE_RATE_RULE_OPERATIONS_PREPARE_MINUTE: ' rule-prepare ' };
    expect(operationPrepareWindows(env)).toHaveLength(1);
    let used = 0;
    check.mockImplementation(async () => ({ rateLimited: (used += 1) > 10 }));
    const [one, two] = [0, 1].map(() =>
      createFirewallWriteRateLimiter(operationPrepareWindows(env), deps()),
    );
    const taken = [];
    for (let i = 0; i < 12; i += 1)
      taken.push(
        (await (i % 2 ? one! : two!).take('operations.prepare:c:7')).ok,
      );
    expect(taken.filter(Boolean)).toHaveLength(10);
    expect(check).toHaveBeenLastCalledWith(
      'rule-prepare',
      expect.objectContaining({ rateLimitKey: 'operations.prepare:c:7' }),
    );
  });

  it('without the rule it is counted in memory, ten a minute', async () => {
    const limiter = createFirewallWriteRateLimiter(
      operationPrepareWindows({}),
      deps(),
    );
    for (let i = 0; i < 10; i += 1)
      expect((await limiter.take(KEY)).ok).toBe(true);
    expect(await limiter.take(KEY)).toMatchObject({ ok: false });
    expect(check).not.toHaveBeenCalled();
  });
});

describe('createFirewallWriteRateLimiter', () => {
  it('ok from every rule: the write is taken, each rule asked once with the person key', async () => {
    const limiter = createFirewallWriteRateLimiter(windows(), deps());
    expect(await limiter.take(KEY)).toEqual({ ok: true });
    expect(check).toHaveBeenCalledTimes(2);
    expect(check.mock.calls.map((c) => c[0])).toEqual([
      'rule-minute',
      'rule-hour',
    ]);
    expect(check.mock.calls[0]![1]).toMatchObject({
      rateLimitKey: KEY,
      timeout: 1500,
    });
    expect(log).not.toHaveBeenCalled();
  });

  it('passes only host and the client address headers, never credentials', async () => {
    const limiter = createFirewallWriteRateLimiter(windows(), deps());
    await limiter.take(KEY);
    const sent = check.mock.calls[0]![1].headers;
    expect([...sent.keys()].sort()).toEqual([
      'host',
      'x-forwarded-for',
      'x-real-ip',
    ]);
  });

  it('limited: refused with the window length as retry time, later rules not asked', async () => {
    check.mockResolvedValueOnce({ rateLimited: true });
    const limiter = createFirewallWriteRateLimiter(windows(), deps());
    expect(await limiter.take(KEY)).toEqual({
      ok: false,
      retryAfterSeconds: 60,
    });
    expect(check).toHaveBeenCalledTimes(1);
  });

  it('an hour refusal reports the hour', async () => {
    check
      .mockResolvedValueOnce({ rateLimited: false })
      .mockResolvedValueOnce({ rateLimited: true });
    const limiter = createFirewallWriteRateLimiter(windows(), deps());
    expect(await limiter.take(KEY)).toEqual({
      ok: false,
      retryAfterSeconds: 3600,
    });
  });

  it('blocked counts as limited', async () => {
    check.mockResolvedValueOnce({ rateLimited: true, error: 'blocked' });
    const limiter = createFirewallWriteRateLimiter(windows(), deps());
    expect(await limiter.take(KEY)).toMatchObject({ ok: false });
  });

  const fallbackCases: [string, () => void, Record<string, unknown>][] = [
    [
      'not-found',
      () => {
        check.mockResolvedValue({ rateLimited: false, error: 'not-found' });
      },
      {},
    ],
    [
      'an error',
      () => {
        check.mockRejectedValue(new Error('status 500'));
      },
      {},
    ],
    [
      'a timeout',
      () => {
        check.mockRejectedValue(
          Object.assign(new Error('timed out'), { name: 'TimeoutError' }),
        );
      },
      {},
    ],
    [
      'unreadable request headers',
      () => undefined,
      { requestHeaders: async () => Promise.reject(new Error('no request')) },
    ],
  ];
  it.each(fallbackCases)(
    '%s: falls back to memory for that window, never all blocked, never unlimited',
    async (_label, arrange, over) => {
      arrange();
      const limiter = createFirewallWriteRateLimiter(windows(), deps(over));
      // The minute window in memory allows 2, then refuses.
      expect(await limiter.take(KEY)).toEqual({ ok: true });
      expect(await limiter.take(KEY)).toEqual({ ok: true });
      expect(await limiter.take(KEY)).toMatchObject({ ok: false });
      // Another person still has a budget.
      expect(await limiter.take('signals.create:8')).toEqual({ ok: true });
      expect(log).toHaveBeenCalledWith('[rate] fallback', {
        rule: 'signals-create-minute',
      });
      // The log line names the rule, never the key or the rule id.
      expect(JSON.stringify(log.mock.calls)).not.toContain('signals.create:');
      expect(JSON.stringify(log.mock.calls)).not.toContain('rule-minute');
    },
  );

  it('writes the firewall admitted count in the fallback budget of the same window', async () => {
    const limiter = createFirewallWriteRateLimiter(windows(), deps());
    // The firewall admits the minute limit (2)...
    expect(await limiter.take(KEY)).toEqual({ ok: true });
    expect(await limiter.take(KEY)).toEqual({ ok: true });
    // ...then becomes unavailable: the fallback starts from 2, not from 0.
    check.mockRejectedValue(new Error('status 500'));
    expect(await limiter.take(KEY)).toEqual({
      ok: false,
      retryAfterSeconds: 60,
    });
  });

  it('outside production: in memory only, the firewall is never asked', async () => {
    const limiter = createFirewallWriteRateLimiter(
      windows(),
      deps({ production: false }),
    );
    expect(await limiter.take(KEY)).toEqual({ ok: true });
    expect(await limiter.take(KEY)).toEqual({ ok: true });
    expect(await limiter.take(KEY)).toMatchObject({ ok: false });
    expect(check).not.toHaveBeenCalled();
  });

  it('no rule ids set (or blank): in memory only, like before', async () => {
    const limiter = createFirewallWriteRateLimiter(
      windows(undefined, '  '),
      deps(),
    );
    expect(await limiter.take(KEY)).toEqual({ ok: true });
    expect(await limiter.take(KEY)).toEqual({ ok: true });
    expect(await limiter.take(KEY)).toEqual({
      ok: false,
      retryAfterSeconds: 60,
    });
    expect(check).not.toHaveBeenCalled();
  });

  it('one rule set: that window asks the firewall, the other counts in memory', async () => {
    const limiter = createFirewallWriteRateLimiter(
      windows('rule-minute', undefined),
      deps(),
    );
    expect(await limiter.take(KEY)).toEqual({ ok: true });
    expect(await limiter.take(KEY)).toEqual({ ok: true });
    expect(await limiter.take(KEY)).toEqual({ ok: true });
    // The hour window in memory allows 3.
    expect(await limiter.take(KEY)).toEqual({
      ok: false,
      retryAfterSeconds: 3600,
    });
    expect(check.mock.calls.every((c) => c[0] === 'rule-minute')).toBe(true);
  });
});

describe('signalCreateWindows', () => {
  it('reads the two rule ids by name and keeps the shared limits', () => {
    const [minute, hour] = signalCreateWindows({
      WRITE_RATE_RULE_SIGNALS_CREATE_MINUTE: 'a',
      WRITE_RATE_RULE_SIGNALS_CREATE_HOUR: 'b',
    });
    expect(minute).toMatchObject({
      name: 'signals-create-minute',
      ruleId: 'a',
      window: { limit: 10, windowMs: 60_000 },
    });
    expect(hour).toMatchObject({
      name: 'signals-create-hour',
      ruleId: 'b',
      window: { limit: 100, windowMs: 3_600_000 },
    });
    expect(signalCreateWindows({})[0]!.ruleId).toBeUndefined();
  });
});

describe('signalVoteWindows and signalUpdateWindows (#2775)', () => {
  it('read their own rule ids by name and keep their own limits', () => {
    expect(
      signalVoteWindows({
        WRITE_RATE_RULE_SIGNALS_VOTE_MINUTE: 'a',
        WRITE_RATE_RULE_SIGNALS_VOTE_HOUR: 'b',
      }),
    ).toEqual([
      {
        name: 'signals-vote-minute',
        ruleId: 'a',
        window: { limit: 60, windowMs: 60_000 },
      },
      {
        name: 'signals-vote-hour',
        ruleId: 'b',
        window: { limit: 600, windowMs: 3_600_000 },
      },
    ]);
    expect(
      signalUpdateWindows({
        WRITE_RATE_RULE_SIGNALS_UPDATE_MINUTE: 'c',
        WRITE_RATE_RULE_SIGNALS_UPDATE_HOUR: 'd',
      }),
    ).toEqual([
      {
        name: 'signals-update-minute',
        ruleId: 'c',
        window: { limit: 30, windowMs: 60_000 },
      },
      {
        name: 'signals-update-hour',
        ruleId: 'd',
        window: { limit: 300, windowMs: 3_600_000 },
      },
    ]);
  });

  it('never read the create rules, so each budget stays separate', () => {
    const env = {
      WRITE_RATE_RULE_SIGNALS_CREATE_MINUTE: 'x',
      WRITE_RATE_RULE_SIGNALS_CREATE_HOUR: 'y',
    };
    for (const w of [...signalVoteWindows(env), ...signalUpdateWindows(env)]) {
      expect(w.ruleId).toBeUndefined();
    }
  });
});

describe('signalCommentWindows (#2610)', () => {
  it('reads its own rule ids by name and keeps its own limits', () => {
    expect(
      signalCommentWindows({
        WRITE_RATE_RULE_SIGNALS_COMMENT_MINUTE: 'a',
        WRITE_RATE_RULE_SIGNALS_COMMENT_HOUR: 'b',
      }),
    ).toEqual([
      {
        name: 'signals-comment-minute',
        ruleId: 'a',
        window: { limit: 10, windowMs: 60_000 },
      },
      {
        name: 'signals-comment-hour',
        ruleId: 'b',
        window: { limit: 60, windowMs: 3_600_000 },
      },
    ]);
    for (const w of signalCommentWindows({
      WRITE_RATE_RULE_SIGNALS_VOTE_MINUTE: 'x',
      WRITE_RATE_RULE_SIGNALS_CREATE_HOUR: 'y',
    })) {
      expect(w.ruleId).toBeUndefined();
    }
  });
});

describe('compass write windows', () => {
  it('read their own rule ids by name and keep their own limits', () => {
    expect(
      compassCreateWindows({
        WRITE_RATE_RULE_COMPASS_CREATE_MINUTE: 'a',
        WRITE_RATE_RULE_COMPASS_CREATE_HOUR: 'b',
      }),
    ).toEqual([
      {
        name: 'compass-create-minute',
        ruleId: 'a',
        window: { limit: 10, windowMs: 60_000 },
      },
      {
        name: 'compass-create-hour',
        ruleId: 'b',
        window: { limit: 100, windowMs: 3_600_000 },
      },
    ]);
    expect(
      compassEditWindows({
        WRITE_RATE_RULE_COMPASS_EDIT_MINUTE: 'c',
        WRITE_RATE_RULE_COMPASS_EDIT_HOUR: 'd',
      }),
    ).toEqual([
      {
        name: 'compass-edit-minute',
        ruleId: 'c',
        window: { limit: 30, windowMs: 60_000 },
      },
      {
        name: 'compass-edit-hour',
        ruleId: 'd',
        window: { limit: 300, windowMs: 3_600_000 },
      },
    ]);
    expect(
      compassCommentWindows({
        WRITE_RATE_RULE_COMPASS_COMMENT_MINUTE: 'e',
        WRITE_RATE_RULE_COMPASS_COMMENT_HOUR: 'f',
      }),
    ).toEqual([
      {
        name: 'compass-comment-minute',
        ruleId: 'e',
        window: { limit: 10, windowMs: 60_000 },
      },
      {
        name: 'compass-comment-hour',
        ruleId: 'f',
        window: { limit: 60, windowMs: 3_600_000 },
      },
    ]);
  });

  it('never read the signal rules, so each budget stays separate', () => {
    const env = {
      WRITE_RATE_RULE_SIGNALS_CREATE_MINUTE: 'x',
      WRITE_RATE_RULE_SIGNALS_CREATE_HOUR: 'y',
    };
    for (const w of [
      ...compassCreateWindows(env),
      ...compassEditWindows(env),
      ...compassCommentWindows(env),
    ]) {
      expect(w.ruleId).toBeUndefined();
    }
  });
});

describe('proposalDraftWindows', () => {
  it('reads its own rule ids by name and keeps its own limits', () => {
    expect(
      proposalDraftWindows({
        WRITE_RATE_RULE_PROPOSALS_DRAFT_MINUTE: 'a',
        WRITE_RATE_RULE_PROPOSALS_DRAFT_HOUR: 'b',
      }),
    ).toEqual([
      {
        name: 'proposals-draft-minute',
        ruleId: 'a',
        window: { limit: 10, windowMs: 60_000 },
      },
      {
        name: 'proposals-draft-hour',
        ruleId: 'b',
        window: { limit: 60, windowMs: 3_600_000 },
      },
    ]);
  });

  it('never reads the rules of another write, so its budget stays separate', () => {
    for (const w of proposalDraftWindows({
      WRITE_RATE_RULE_SIGNALS_CREATE_MINUTE: 'x',
      WRITE_RATE_RULE_SIGNALS_CREATE_HOUR: 'y',
      WRITE_RATE_RULE_PIPELINE_CREATE_MINUTE: 'z',
    })) {
      expect(w.ruleId).toBeUndefined();
    }
  });
});

describe('pipeline write windows', () => {
  it('read their own rule ids by name and keep their own limits', () => {
    expect(
      pipelineCreateWindows({
        WRITE_RATE_RULE_PIPELINE_CREATE_MINUTE: 'a',
        WRITE_RATE_RULE_PIPELINE_CREATE_HOUR: 'b',
      }),
    ).toEqual([
      {
        name: 'pipeline-create-minute',
        ruleId: 'a',
        window: { limit: 10, windowMs: 60_000 },
      },
      {
        name: 'pipeline-create-hour',
        ruleId: 'b',
        window: { limit: 100, windowMs: 3_600_000 },
      },
    ]);
    expect(
      pipelineEditWindows({
        WRITE_RATE_RULE_PIPELINE_EDIT_MINUTE: 'c',
        WRITE_RATE_RULE_PIPELINE_EDIT_HOUR: 'd',
      }),
    ).toEqual([
      {
        name: 'pipeline-edit-minute',
        ruleId: 'c',
        window: { limit: 30, windowMs: 60_000 },
      },
      {
        name: 'pipeline-edit-hour',
        ruleId: 'd',
        window: { limit: 300, windowMs: 3_600_000 },
      },
    ]);
  });

  it('never read the signal rules, so each budget stays separate', () => {
    const env = {
      WRITE_RATE_RULE_SIGNALS_CREATE_MINUTE: 'x',
      WRITE_RATE_RULE_SIGNALS_CREATE_HOUR: 'y',
    };
    for (const w of [
      ...pipelineCreateWindows(env),
      ...pipelineEditWindows(env),
    ]) {
      expect(w.ruleId).toBeUndefined();
    }
  });
});
