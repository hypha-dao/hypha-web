import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

vi.mock('server-only', () => ({}));

import { createOnboardingToolSet } from '../onboarding-tool-set';
import {
  ONBOARDING_REALTIME_TOOL_NAMES,
  pickOnboardingRealtimeTools,
} from '../onboarding-realtime-tool-names';
import type { ChatRouteTool } from '../types';

function stubTool(): ChatRouteTool {
  return {
    inputSchema: z.object({}),
    execute: async () => ({ ok: true }),
  };
}

describe('pickOnboardingRealtimeTools', () => {
  it('returns only named Realtime tools when present', () => {
    const tools: Record<string, ChatRouteTool> = {
      extra_tool: stubTool(),
    };
    for (const name of ONBOARDING_REALTIME_TOOL_NAMES) {
      tools[name] = stubTool();
    }

    const picked = pickOnboardingRealtimeTools(tools);
    expect(Object.keys(picked).sort()).toEqual(
      [...ONBOARDING_REALTIME_TOOL_NAMES].sort(),
    );
    expect(picked.extra_tool).toBeUndefined();
  });

  it('skips Realtime names that are not in the source map', () => {
    const picked = pickOnboardingRealtimeTools({
      onboarding_guidance: stubTool(),
      get_space_by_slug: stubTool(),
    });
    expect(Object.keys(picked).sort()).toEqual([
      'get_space_by_slug',
      'onboarding_guidance',
    ]);
  });
});

describe('createOnboardingToolSet registration', () => {
  it('registers the onboarding create tool and the blueprint tools with the flag on', () => {
    const tools = createOnboardingToolSet({
      authToken: 'test-token',
      featureGates: {
        onboardingWriteToolsEnabled: true,
        ecosystemAutomationEnabled: true,
      },
    });
    expect(Object.keys(tools)).toContain('create_space_from_onboarding');
    expect(Object.keys(tools)).toContain('propose_organisation_blueprint');
    expect(Object.keys(tools)).toContain('generate_ecosystem_blueprint');
    expect(Object.keys(tools)).not.toContain('create_ecosystem_space');
  });

  it('does not register the removed tool when gates are omitted', () => {
    const tools = createOnboardingToolSet({ authToken: 'test-token' });
    expect(Object.keys(tools)).toContain('create_space_from_onboarding');
    expect(Object.keys(tools)).not.toContain('create_ecosystem_space');
  });

  it('does not list the removed tool in the Realtime tool names', () => {
    expect(ONBOARDING_REALTIME_TOOL_NAMES).not.toContain(
      'create_ecosystem_space',
    );
  });
});
