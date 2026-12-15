import { describe, expect, it } from 'vitest';

import { MEMBER_ENERGY_MEMBERSHIP_SWR } from '@hypha-platform/core/energy-home';

describe('mobile energy tab membership probe', () => {
  it('does not request or poll interval_readings just to show the tab', () => {
    expect(MEMBER_ENERGY_MEMBERSHIP_SWR).toEqual({
      includeTelemetry: false,
      refreshInterval: 0,
      revalidateOnFocus: false,
    });
  });
});
