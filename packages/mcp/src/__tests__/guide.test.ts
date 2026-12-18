import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AGENT_GUIDE,
  AGENT_GUIDE_URI,
  AGENT_INSTRUCTIONS,
  PROMPT_ORDER,
  PROMPTS,
  RESOURCES,
  SERVER_INSTRUCTIONS,
  TOOL_ORDER,
} from '../descriptions';
import { connect, makeDeps } from './harness';

const TOOL_NAME = /hypha_[a-z0-9_]+/g;

const namedTools = (text: string): string[] => [
  ...new Set(text.match(TOOL_NAME) ?? []),
];

describe('agent guide names only real tools', () => {
  it('the guide, instructions and prompts only mention tools from TOOL_ORDER', () => {
    const allowed = new Set<string>(TOOL_ORDER);
    const texts = [
      AGENT_GUIDE,
      AGENT_INSTRUCTIONS,
      ...PROMPT_ORDER.map((name) => PROMPTS[name].message),
      RESOURCES.agentGuide.description,
    ];
    for (const text of texts) {
      for (const name of namedTools(text)) {
        expect(allowed.has(name), name).toBe(true);
      }
    }
  });

  it('the copyable skill is the guide body with frontmatter', () => {
    const skill = readFileSync(
      new URL('../../skill/SKILL.md', import.meta.url),
      'utf8',
    );
    expect(skill.startsWith('---\n')).toBe(true);
    const body = skill.replace(/^---\n[\s\S]*?\n---\n\n/, '');
    expect(body).toBe(AGENT_GUIDE);
    expect(skill.split('\n').length).toBeLessThan(200);
  });
});

describe('agent guide is advertised on the server', () => {
  it('instructions name the resource, the prompts and the three workflows', () => {
    expect(SERVER_INSTRUCTIONS).toContain(AGENT_INSTRUCTIONS);
    expect(SERVER_INSTRUCTIONS).toContain(AGENT_GUIDE_URI);
    for (const name of PROMPT_ORDER) {
      expect(SERVER_INSTRUCTIONS).toContain(name);
    }
    expect(SERVER_INSTRUCTIONS).toMatch(/Quest draft/i);
    expect(SERVER_INSTRUCTIONS).toMatch(/progress update/i);
    expect(SERVER_INSTRUCTIONS).toMatch(/Signals digest/i);
  });

  it('lists the resource and prompts in a fixed order, and reads them', async () => {
    const { client, close } = await connect(makeDeps().deps);
    try {
      const { resources } = await client.listResources();
      expect(resources.map((r) => r.uri)).toEqual([AGENT_GUIDE_URI]);
      expect(resources[0]?.name).toBe(RESOURCES.agentGuide.name);

      const { contents } = await client.readResource({ uri: AGENT_GUIDE_URI });
      expect(contents).toEqual([
        {
          uri: AGENT_GUIDE_URI,
          mimeType: 'text/markdown',
          text: AGENT_GUIDE,
        },
      ]);

      const { prompts } = await client.listPrompts();
      expect(prompts.map((p) => p.name)).toEqual([...PROMPT_ORDER]);

      const onboard = await client.getPrompt({ name: 'hypha-onboard' });
      expect(onboard.messages).toEqual([
        {
          role: 'user',
          content: { type: 'text', text: PROMPTS['hypha-onboard'].message },
        },
      ]);
    } finally {
      await close();
    }
  });

  it('offers the same guide when writes are on', async () => {
    const { client, close } = await connect(
      makeDeps({ writesEnabled: true }).deps,
    );
    try {
      const { prompts } = await client.listPrompts();
      expect(prompts.map((p) => p.name)).toEqual([...PROMPT_ORDER]);
      const { contents } = await client.readResource({ uri: AGENT_GUIDE_URI });
      expect(contents[0]).toMatchObject({ text: AGENT_GUIDE });
    } finally {
      await close();
    }
  });
});
