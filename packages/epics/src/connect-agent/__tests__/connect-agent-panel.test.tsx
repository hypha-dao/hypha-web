// @vitest-environment jsdom
import React from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../i18n/src/messages/en.json';
import { CONNECT_AGENT_APPS, stepsFor, TRY_QUESTION } from '../builders';
import {
  CONNECT_AGENT_PICK,
  ConnectAgentPanel,
  type ConnectAgentView,
} from '../connect-agent-panel';

const availability = vi.hoisted(() => ({
  value: { available: false } as
    | { available: false }
    | { available: true; mcpUrl: string; authUrl: string },
}));
vi.mock('../use-connect-agent-availability', () => ({
  useConnectAgentAvailability: () => availability.value,
}));

// Invented addresses, safe to appear in test output.
const MCP = 'https://mcp.example.test/mcp';
const AUTH = 'https://auth.example.test';

/** A missing translation fails the test instead of showing a key path. */
const strict = (error: Error) => {
  throw error;
};
const messages = { ConnectAgent: en.ConnectAgent };

function Harness({ initial }: { initial?: ConnectAgentView }) {
  const [view, setView] = React.useState<ConnectAgentView>(
    initial ?? CONNECT_AGENT_PICK,
  );
  return (
    <NextIntlClientProvider locale="en" messages={messages} onError={strict}>
      <ConnectAgentPanel
        mcpUrl={MCP}
        authUrl={AUTH}
        lang="en"
        view={view}
        onViewChange={setView}
      />
    </NextIntlClientProvider>
  );
}

/** An app row reads "<name> <hint>", so match on the start of its name. */
const appButton = (name: string) =>
  screen.getByRole('button', {
    name: new RegExp(
      `^${name.replace(
        /[()]/g,
        'const clipboard =',
      )} (Web|Terminal|Editor|Any app)`,
    ),
  });

const clipboard = (impl: () => Promise<void>) =>
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn(impl) },
    configurable: true,
  });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  availability.value = { available: false };
});

describe('ConnectAgentPanel', () => {
  it('lists the six apps and links to the connected apps page', () => {
    render(<Harness />);
    for (const [name, hint] of [
      ['Claude', 'Web and desktop'],
      ['ChatGPT', 'Web'],
      ['Claude Code', 'Terminal'],
      ['Grok Build (Cursor)', 'Editor'],
      ['VS Code', 'Editor'],
      ['Others / General instructions', 'Any app'],
    ]) {
      expect(
        screen.getByRole('button', { name: `${name} ${hint}` }),
      ).toBeTruthy();
    }
    const manage = screen.getByRole('link', { name: /Manage connected apps/ });
    expect(manage.getAttribute('href')).toBe(`${AUTH}/auth/apps?lang=en`);
    expect(manage.getAttribute('target')).toBe('_blank');
    expect(manage.getAttribute('rel')).toContain('noopener');
  });

  it('has every text for every card of every app (no missing translation)', () => {
    for (const app of CONNECT_AGENT_APPS) {
      stepsFor(app, MCP).forEach((_, index) => {
        const html = renderToStaticMarkup(
          <Harness initial={{ kind: 'step', app, index }} />,
        );
        expect(html).not.toContain('ConnectAgent.');
        expect(html).not.toContain('steps.');
        expect(html).not.toContain('actions.');
      });
    }
  });

  it('shows the exact command for Claude Code and moves on after a copy', async () => {
    const write = vi.fn(async () => undefined);
    clipboard(write);
    render(<Harness />);
    fireEvent.click(appButton('Claude Code'));
    expect(
      screen.getByText(
        'claude mcp add --transport http --scope user hypha https://mcp.example.test/mcp',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy command' }));
    });
    expect(write).toHaveBeenCalledWith(
      'claude mcp add --transport http --scope user hypha https://mcp.example.test/mcp',
    );
    expect(screen.getByRole('button', { name: /Copied/ })).toBeTruthy();
    // The next card slides in after a short pause.
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
    await act(async () => {
      vi.advanceTimersByTime(800);
    });
    expect(screen.getByText('Step 2 of 3')).toBeTruthy();
    expect(screen.getByText('claude mcp login hypha')).toBeTruthy();
  });

  it('does not say Copied, and does not move on, when copying fails', async () => {
    clipboard(async () => {
      throw new Error('denied');
    });
    // The older route fails too (jsdom has no execCommand).
    (document as unknown as { execCommand: () => boolean }).execCommand = () =>
      false;
    render(<Harness />);
    fireEvent.click(appButton('Claude Code'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy command' }));
    });
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.queryByText('Copied')).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('Could not copy');
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
    // The text stays on screen to copy by hand.
    expect(screen.getByText(/claude mcp add/)).toBeTruthy();
  });

  it('goes back one card, then to the list', () => {
    render(<Harness initial={{ kind: 'step', app: 'cursor', index: 1 }} />);
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    expect(
      screen.getByRole('heading', { name: 'Connect my agent' }),
    ).toBeTruthy();
  });

  it('offers an install link and the settings to copy for Cursor', () => {
    render(<Harness initial={{ kind: 'step', app: 'cursor', index: 0 }} />);
    const install = screen.getByRole('link', { name: /Install/ });
    expect(install.getAttribute('href')).toMatch(
      /^cursor:\/\/anysphere\.cursor-deeplink\/mcp\/install\?name=hypha&config=/,
    );
    // A custom-scheme link opens in place, not in a new tab.
    expect(install.getAttribute('target')).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Copy settings instead' }),
    ).toBeTruthy();
  });

  it('ends on "Try it" with the question, and says where approved apps appear', () => {
    render(<Harness initial={{ kind: 'step', app: 'claude', index: 2 }} />);
    expect(screen.getByText(TRY_QUESTION)).toBeTruthy();
    expect(screen.getByText(/Approved apps appear under/)).toBeTruthy();
  });

  it('opens Claude with the prefilled link in a new tab', () => {
    render(<Harness initial={{ kind: 'step', app: 'claude', index: 0 }} />);
    const open = screen.getByRole('link', { name: /Open Claude/ });
    expect(open.getAttribute('href')).toContain(
      'https://claude.ai/customize/connectors?modal=add-custom-connector',
    );
    expect(open.getAttribute('target')).toBe('_blank');
  });
});

describe('ConnectAgentPanel: late and failed copies', () => {
  it('does not move on when the person left the card before the copy finished', async () => {
    let finish: () => void = () => undefined;
    clipboard(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    render(<Harness />);
    fireEvent.click(appButton('Claude Code'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy command' }));
    // Back to the list, then another app, before the clipboard answers.
    fireEvent.click(screen.getByRole('button', { name: /Back/ }));
    fireEvent.click(appButton('VS Code'));
    await act(async () => {
      finish();
    });
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();
    expect(screen.queryByText('Copied')).toBeNull();
  });

  it('shows the settings to select by hand when copying them fails', async () => {
    clipboard(async () => {
      throw new Error('denied');
    });
    (document as unknown as { execCommand: () => boolean }).execCommand = () =>
      false;
    render(<Harness initial={{ kind: 'step', app: 'cursor', index: 0 }} />);
    expect(screen.queryByText(/"mcpServers"/)).toBeNull();
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Copy settings instead' }),
      );
    });
    expect(screen.getByRole('alert').textContent).toContain('Could not copy');
    expect(screen.getByText(/"mcpServers"/)).toBeTruthy();
  });

  it('has a ChatGPT card to grant permissions, then one to pick Hypha with @ and ask', () => {
    expect(stepsFor('chatgpt', MCP)).toHaveLength(4);
    render(<Harness initial={{ kind: 'step', app: 'chatgpt', index: 2 }} />);
    expect(
      screen.getByRole('heading', { name: 'Grant permissions' }),
    ).toBeTruthy();
    expect(screen.getByText(/^Press Continue to/).textContent).toBe(
      'Press Continue to hypha.earth. Sign in to Hypha if asked, choose the permissions you want and approve. You then return to ChatGPT.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Done, next' }));
    expect(screen.getByText('Step 4 of 4')).toBeTruthy();
    expect(screen.getByText(/type @ and select/).textContent).toBe(
      'In a new chat, type @ and select hypha.earth. Then ask:',
    );
    expect(screen.getByText(TRY_QUESTION)).toBeTruthy();
  });

  it('numbers the steps for adding Hypha in ChatGPT, under the fixed name', () => {
    render(<Harness initial={{ kind: 'step', app: 'chatgpt', index: 1 }} />);
    expect(screen.getByRole('list').tagName).toBe('OL');
    expect(
      screen.getAllByRole('listitem').map((item) => item.textContent),
    ).toEqual([
      'Press Add, then Add custom MCP server.',
      'Name it hypha.earth.',
      'Paste the address as the Server URL and choose OAuth.',
      'Finish the form and press Create as a plugin.',
    ]);
  });
});

describe('ConnectAgentButton', () => {
  it('renders nothing for anyone who may not use it (no teaser)', async () => {
    const { ConnectAgentButton } = await import('../connect-agent-button');
    availability.value = { available: false };
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={messages} onError={strict}>
        <ConnectAgentButton lang="en" />
      </NextIntlClientProvider>,
    );
    expect(container.innerHTML).toBe('');
  });

  it('renders the trigger for an allowed person', async () => {
    const { ConnectAgentButton } = await import('../connect-agent-button');
    availability.value = { available: true, mcpUrl: MCP, authUrl: AUTH };
    render(
      <NextIntlClientProvider locale="en" messages={messages} onError={strict}>
        <ConnectAgentButton lang="en" />
      </NextIntlClientProvider>,
    );
    expect(
      screen.getByRole('button', { name: 'Connect my AI agent to Hypha' }),
    ).toBeTruthy();
  });
});
