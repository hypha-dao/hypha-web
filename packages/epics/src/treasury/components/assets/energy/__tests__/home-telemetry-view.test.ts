import { describe, expect, it } from 'vitest';

import { telemetryPaint, telemetryRetryMessages } from '../home-telemetry-view';

const live = {
  enabled: true,
  configured: true,
  dataFrom: '2026-11-29T00:00:00.000Z',
};

const empty = {
  enabled: true,
  configured: true,
  dataFrom: null,
};

const unconfigured = {
  enabled: false,
  configured: false,
  dataFrom: null,
};

describe('telemetryPaint', () => {
  it('keeps real readings as live even when people/energy/home is empty', () => {
    expect(
      telemetryPaint({
        matching: live,
        error: undefined,
        loading: false,
      }),
    ).toBe('live');
  });

  it('does not stay loading when the community list is empty', () => {
    expect(
      telemetryPaint({
        matching: empty,
        error: undefined,
        loading: false,
      }),
    ).toBe('empty');
  });

  it('leaves loading as soon as telemetry fails, instead of retrying the skeleton', () => {
    expect(
      telemetryPaint({
        matching: undefined,
        error: new Error('503'),
        loading: false,
      }),
    ).toBe('error');
  });

  it('never treats example charts as live', () => {
    expect(
      telemetryPaint({
        matching: unconfigured,
        error: undefined,
        loading: false,
      }),
    ).toBe('example');
  });

  it('shows a skeleton only before the first payload or error', () => {
    expect(
      telemetryPaint({
        matching: undefined,
        error: undefined,
        loading: true,
      }),
    ).toBe('loading');
  });

  it('does not paint example charts when the energy DB is configured', () => {
    expect(
      telemetryPaint({
        matching: { enabled: false, configured: true, dataFrom: null },
        error: undefined,
        loading: false,
      }),
    ).toBe('empty');
  });

  it('keeps cached live readings even when a later refresh fails', () => {
    expect(
      telemetryPaint({
        matching: live,
        error: new Error('503'),
        loading: false,
      }),
    ).toBe('live');
  });
});

describe('telemetryRetryMessages', () => {
  it('keeps the incomplete notice next to a refresh error on a partial cache', () => {
    expect(
      telemetryRetryMessages({
        paint: 'live',
        error: new Error('503-sentinel'),
        matching: { partial: true },
      }),
    ).toEqual(['telemetryError', 'telemetryPartial']);
  });

  it('shows only the error when a complete cached window fails to refresh', () => {
    expect(
      telemetryRetryMessages({
        paint: 'live',
        error: new Error('503-sentinel'),
        matching: { partial: false },
      }),
    ).toEqual(['telemetryError']);
  });

  it('shows only the incomplete notice when a partial fill has not failed', () => {
    expect(
      telemetryRetryMessages({
        paint: 'live',
        error: undefined,
        matching: { partial: true },
      }),
    ).toEqual(['telemetryPartial']);
  });
});
