import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CONNECT_AGENT_APPS,
  agentPrompt,
  claudeCodeAddCommand,
  claudeCodeLoginCommand,
  claudeConnectorLink,
  cursorConfigJson,
  cursorInstallLink,
  manageAppsLink,
  TRY_QUESTION,
  stepsFor,
  vscodeConfigJson,
  vscodeInstallLink,
} from '../builders';

// An invented address, safe to appear in test output.
const MCP = 'https://mcp.example.test/mcp';

const decodeCursor = (link: string) => {
  const url = new URL(link.replace('cursor://', 'https://'));
  return JSON.parse(
    Buffer.from(url.searchParams.get('config')!, 'base64').toString('utf8'),
  );
};

/** How each locale names signals in the brackets (the app's own word for them). */
const SIGNALS_WORD: Record<string, string> = {
  de: 'Signale',
  en: 'signals',
  es: 'señales',
  fr: 'signaux',
  mk: 'сигнали',
  nl: 'signalen',
  no: 'signaler',
  pt: 'sinais',
};

describe('connect-agent builders', () => {
  it('builds the Claude Code commands with the server name hypha', () => {
    expect(claudeCodeAddCommand(MCP)).toBe(
      'claude mcp add --transport http --scope user hypha https://mcp.example.test/mcp',
    );
    expect(claudeCodeLoginCommand()).toBe('claude mcp login hypha');
  });

  it("builds Claude's custom connector link with an encoded address", () => {
    expect(claudeConnectorLink(MCP)).toBe(
      'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Hypha&connectorUrl=https%3A%2F%2Fmcp.example.test%2Fmcp',
    );
  });

  it("builds Cursor's install link: base64 of the bare server entry, then URL-encoded", () => {
    const link = cursorInstallLink(MCP);
    expect(
      link.startsWith(
        'cursor://anysphere.cursor-deeplink/mcp/install?name=hypha&config=',
      ),
    ).toBe(true);
    // The padding "=" and any "+" or "/" are percent-encoded in the query.
    expect(link.split('config=')[1]).not.toMatch(/[=+/]/);
    expect(decodeCursor(link)).toEqual({
      url: MCP,
      auth: { CLIENT_ID: 'hypha-cursor' },
    });
  });

  it('gives Cursor the same entry as copyable settings', () => {
    expect(JSON.parse(cursorConfigJson(MCP))).toEqual({
      mcpServers: { hypha: { url: MCP, auth: { CLIENT_ID: 'hypha-cursor' } } },
    });
  });

  it("builds VS Code's install link: URL-encoded JSON with a name", () => {
    const link = vscodeInstallLink(MCP);
    expect(link.startsWith('vscode:mcp/install?')).toBe(true);
    const json = decodeURIComponent(link.slice('vscode:mcp/install?'.length));
    expect(JSON.parse(json)).toEqual({ name: 'hypha', type: 'http', url: MCP });
    expect(JSON.parse(vscodeConfigJson(MCP))).toEqual({
      servers: { hypha: { type: 'http', url: MCP } },
    });
  });

  it('keeps the prompt free of personal data and names only the public address', () => {
    const prompt = agentPrompt(MCP);
    expect(prompt).toContain(MCP);
    expect(prompt).toContain('hypha-cursor');
    expect(prompt).toContain('never ask me for passwords, codes or tokens');
    expect(prompt).toContain('Quest draft');
    expect(prompt).toContain('Signals digest');
    expect(prompt).not.toMatch(/@|did:privy|token=|Bearer/);
  });

  it('links to the connected apps page in the person language', () => {
    expect(manageAppsLink('https://auth.example.test', 'pt')).toBe(
      'https://auth.example.test/auth/apps?lang=pt',
    );
    expect(manageAppsLink('https://auth.example.test')).toBe(
      'https://auth.example.test/auth/apps',
    );
  });

  it('gives every app cards that end in "Try it", each with one action', () => {
    for (const app of CONNECT_AGENT_APPS) {
      const steps = stepsFor(app, MCP);
      expect(steps.length).toBeGreaterThanOrEqual(2);
      expect(steps.at(-1)?.action).toMatchObject({
        kind: 'copy',
        value: TRY_QUESTION,
      });
      for (const step of steps) {
        expect(step.action.labelKey).toMatch(/^actions\./);
      }
    }
  });

  it('offers the settings to copy beside an install link, for Cursor and VS Code only', () => {
    for (const app of CONNECT_AGENT_APPS) {
      const first = stepsFor(app, MCP)[0]!;
      expect(Boolean(first.alternative)).toBe(
        app === 'cursor' || app === 'vscode',
      );
    }
  });

  it('asks the "Try it" question that introduces signals, in every language', () => {
    expect(TRY_QUESTION).toBe(
      "What topics (signals) have been raised in my Hypha spaces that I haven't weighed in on yet? Show me the top three.",
    );
    expect(TRY_QUESTION).not.toMatch(/vote|proposal/i);
    for (const locale of ['de', 'en', 'es', 'fr', 'mk', 'nl', 'no', 'pt']) {
      const { ConnectAgent } = JSON.parse(
        readFileSync(
          new URL(
            `../../../../i18n/src/messages/${locale}.json`,
            import.meta.url,
          ),
          'utf8',
        ),
      );
      const question: string = ConnectAgent.tryQuestion;
      // The word for "signals" sits in brackets, so the example teaches the concept.
      const inBrackets = /\(([^()]+)\)/.exec(question)?.[1];
      expect(inBrackets).toBe(SIGNALS_WORD[locale]);
      expect(question).not.toMatch(/vote|proposal/i);
    }
    expect(
      JSON.parse(
        readFileSync(
          new URL('../../../../i18n/src/messages/en.json', import.meta.url),
          'utf8',
        ),
      ).ConnectAgent.tryQuestion,
    ).toBe(TRY_QUESTION);
  });
});
