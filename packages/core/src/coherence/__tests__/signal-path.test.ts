import { describe, expect, it } from 'vitest';
import { signalPath } from '../signal-path';

describe('signalPath', () => {
  it('points at the signal page', () => {
    expect(signalPath('en', 'hypha', 'coh-1')).toBe(
      '/en/dho/hypha/coherence/signal/coh-1',
    );
  });

  it('encodes the slug', () => {
    expect(signalPath('en', 'hypha', 'a b/c')).toBe(
      '/en/dho/hypha/coherence/signal/a%20b%2Fc',
    );
  });

  it('keeps msg and joinCall, and never writes signal=', () => {
    const href = signalPath('de', 'hypha', 'coh-1', {
      msg: '$ev:1',
      joinCall: true,
    });
    expect(href).toBe(
      '/de/dho/hypha/coherence/signal/coh-1?msg=%24ev%3A1&joinCall=1',
    );
    expect(href).not.toContain('signal=');
  });

  it('ignores a blank msg', () => {
    expect(signalPath('en', 'hypha', 'coh-1', { msg: '  ' })).toBe(
      '/en/dho/hypha/coherence/signal/coh-1',
    );
  });
});
