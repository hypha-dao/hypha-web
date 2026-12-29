/**
 * What a person copies or opens to connect an AI app to Hypha, one pure function per app, so the
 * exact strings are testable. TEMPORARY pilot feature (#2717): see
 * `apps/web/src/lib/connect-agent/availability.ts`.
 *
 * Formats checked against each app's official docs on 2026-12-01 (see the PR text): Claude Code
 * `claude mcp add`, Claude's custom connector link, ChatGPT's Plugins page, Cursor's and VS Code's
 * install links. Nothing here is a secret: the addresses and the client id are public.
 */

export type ConnectAgentAppId =
  | 'claude'
  | 'chatgpt'
  | 'claude-code'
  | 'cursor'
  | 'vscode'
  | 'other';

/** The server name every app shows. */
export const SERVER_NAME = 'hypha';
/**
 * The name the ChatGPT cards have the person give Hypha, then look for. Passed into the texts as
 * `{name}`, so no translation changes it.
 */
export const CHATGPT_APP_NAME = 'hypha.earth';
/** Hypha's registered client for Cursor (a database row; its id is public by design). */
export const CURSOR_CLIENT_ID = 'hypha-cursor';
export const CHATGPT_PLUGINS_URL = 'https://chatgpt.com/plugins';
/**
 * What the last card has the person ask their app (English source; shown translated through
 * `ConnectAgent.tryQuestion`). It introduces "signals" on purpose and needs only the read tools.
 */
export const TRY_QUESTION =
  "What topics (signals) have been raised in my Hypha spaces that I haven't weighed in on yet? Show me the top three.";

export const claudeCodeAddCommand = (mcpUrl: string) =>
  `claude mcp add --transport http --scope user ${SERVER_NAME} ${mcpUrl}`;

export const claudeCodeLoginCommand = () => `claude mcp login ${SERVER_NAME}`;

/** Opens claude.ai's "Add custom connector" dialog with the name and address filled in. */
export const claudeConnectorLink = (mcpUrl: string) =>
  `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(
    'Hypha',
  )}&connectorUrl=${encodeURIComponent(mcpUrl)}`;

/** The server entry for Cursor's `~/.cursor/mcp.json` (also what its install link carries). */
export const cursorServerEntry = (mcpUrl: string) => ({
  url: mcpUrl,
  auth: { CLIENT_ID: CURSOR_CLIENT_ID },
});

export const cursorConfigJson = (mcpUrl: string) =>
  JSON.stringify(
    { mcpServers: { [SERVER_NAME]: cursorServerEntry(mcpUrl) } },
    null,
    2,
  );

const toBase64 = (text: string) =>
  typeof btoa === 'function'
    ? btoa(text)
    : Buffer.from(text, 'utf8').toString('base64');

/** `cursor://…/mcp/install?name=…&config=<base64 of the server entry>`, config URL-encoded. */
export const cursorInstallLink = (mcpUrl: string) =>
  `cursor://anysphere.cursor-deeplink/mcp/install?name=${SERVER_NAME}&config=${encodeURIComponent(
    toBase64(JSON.stringify(cursorServerEntry(mcpUrl))),
  )}`;

const vscodeServerEntry = (mcpUrl: string) => ({
  type: 'http',
  url: mcpUrl,
});

/** `vscode:mcp/install?<URL-encoded JSON with a name>`. */
export const vscodeInstallLink = (mcpUrl: string) =>
  `vscode:mcp/install?${encodeURIComponent(
    JSON.stringify({ name: SERVER_NAME, ...vscodeServerEntry(mcpUrl) }),
  )}`;

export const vscodeConfigJson = (mcpUrl: string) =>
  JSON.stringify(
    { servers: { [SERVER_NAME]: vscodeServerEntry(mcpUrl) } },
    null,
    2,
  );

/**
 * The text a person pastes into any AI agent. Fixed, English (agents read it, not people), and
 * free of personal data: only the public address.
 */
export const agentPrompt = (mcpUrl: string) =>
  [
    `Please connect yourself to Hypha's MCP server so I can use Hypha from here.`,
    `Address: ${mcpUrl} (remote HTTP, signs in with OAuth in the browser; name it "${SERVER_NAME}").`,
    `If you can add MCP servers yourself, show me the change and make it only after I agree. If you cannot, tell me the shortest steps for this app.`,
    `In Cursor the sign-in needs the client id "${CURSOR_CLIENT_ID}"; for any other app do not invent a client id.`,
    `I sign in myself in my browser: never ask me for passwords, codes or tokens.`,
    `When it works, follow Hypha's MCP server instructions: briefly offer a Quest draft for this project, periodic quest progress updates, and a daily Signals digest, and wait for me to opt in. Always confirm before writing anything to Hypha.`,
    `Then ask me: ${TRY_QUESTION}`,
  ].join('\n');

/** The connected-apps page on the authorization server, in the person's language. */
export const manageAppsLink = (authUrl: string, lang?: string) => {
  const url = new URL('/auth/apps', authUrl);
  if (lang) url.searchParams.set('lang', lang);
  return url.toString();
};

export type StepAction =
  | {
      kind: 'copy';
      value: string;
      /** When set, the shown and copied text is this translation, and `value` is the English fallback. */
      valueKey?: string;
      labelKey: string;
      display?: 'code' | 'text';
    }
  | { kind: 'link'; href: string; labelKey: string }
  /** Nothing to do here; the person confirms they did it. */
  | { kind: 'next'; labelKey: string };

export type Step = {
  titleKey: string;
  bodyKey: string;
  /** Numbered instructions under the body, one message key each. */
  listKeys?: string[];
  action: StepAction;
  /** A second way to do the same step (the settings to copy when an install link does nothing). */
  alternative?: { kind: 'copy'; value: string; labelKey: string };
};

const tryIt = (): Step => ({
  titleKey: 'steps.tryIt.title',
  bodyKey: 'steps.tryIt.body',
  action: {
    kind: 'copy',
    value: TRY_QUESTION,
    valueKey: 'tryQuestion',
    labelKey: 'actions.copyQuestion',
    display: 'text',
  },
});

/** The cards of one app, in order. The last one is always "Try it". */
export function stepsFor(app: ConnectAgentAppId, mcpUrl: string): Step[] {
  switch (app) {
    case 'claude':
      return [
        {
          titleKey: 'steps.claude.open.title',
          bodyKey: 'steps.claude.open.body',
          action: {
            kind: 'link',
            href: claudeConnectorLink(mcpUrl),
            labelKey: 'actions.openClaude',
          },
        },
        {
          titleKey: 'steps.claude.finish.title',
          bodyKey: 'steps.claude.finish.body',
          action: { kind: 'next', labelKey: 'actions.doneNext' },
        },
        tryIt(),
      ];
    case 'chatgpt':
      return [
        {
          titleKey: 'steps.chatgpt.copy.title',
          bodyKey: 'steps.chatgpt.copy.body',
          action: {
            kind: 'copy',
            value: mcpUrl,
            labelKey: 'actions.copyAddress',
            display: 'code',
          },
        },
        {
          titleKey: 'steps.chatgpt.add.title',
          bodyKey: 'steps.chatgpt.add.body',
          listKeys: ['add', 'name', 'address', 'finish'].map(
            (item) => `steps.chatgpt.add.list.${item}`,
          ),
          action: {
            kind: 'link',
            href: CHATGPT_PLUGINS_URL,
            labelKey: 'actions.openChatgpt',
          },
        },
        {
          titleKey: 'steps.chatgpt.grant.title',
          bodyKey: 'steps.chatgpt.grant.body',
          action: { kind: 'next', labelKey: 'actions.doneNext' },
        },
        // The question only reaches Hypha in a chat where it was picked with @.
        { ...tryIt(), bodyKey: 'steps.chatgpt.tryIt.body' },
      ];
    case 'claude-code':
      return [
        {
          titleKey: 'steps.claudeCode.add.title',
          bodyKey: 'steps.claudeCode.add.body',
          action: {
            kind: 'copy',
            value: claudeCodeAddCommand(mcpUrl),
            labelKey: 'actions.copyCommand',
            display: 'code',
          },
        },
        {
          titleKey: 'steps.claudeCode.login.title',
          bodyKey: 'steps.claudeCode.login.body',
          action: {
            kind: 'copy',
            value: claudeCodeLoginCommand(),
            labelKey: 'actions.copyCommand',
            display: 'code',
          },
        },
        tryIt(),
      ];
    case 'cursor':
      return [
        {
          titleKey: 'steps.cursor.install.title',
          bodyKey: 'steps.cursor.install.body',
          action: {
            kind: 'link',
            href: cursorInstallLink(mcpUrl),
            labelKey: 'actions.install',
          },
          alternative: {
            kind: 'copy',
            value: cursorConfigJson(mcpUrl),
            labelKey: 'actions.copySettings',
          },
        },
        {
          titleKey: 'steps.cursor.signIn.title',
          bodyKey: 'steps.cursor.signIn.body',
          action: { kind: 'next', labelKey: 'actions.doneNext' },
        },
        tryIt(),
      ];
    case 'vscode':
      return [
        {
          titleKey: 'steps.vscode.install.title',
          bodyKey: 'steps.vscode.install.body',
          action: {
            kind: 'link',
            href: vscodeInstallLink(mcpUrl),
            labelKey: 'actions.install',
          },
          alternative: {
            kind: 'copy',
            value: vscodeConfigJson(mcpUrl),
            labelKey: 'actions.copySettings',
          },
        },
        {
          titleKey: 'steps.vscode.start.title',
          bodyKey: 'steps.vscode.start.body',
          action: { kind: 'next', labelKey: 'actions.doneNext' },
        },
        tryIt(),
      ];
    case 'other':
      return [
        {
          titleKey: 'steps.other.prompt.title',
          bodyKey: 'steps.other.prompt.body',
          action: {
            kind: 'copy',
            value: agentPrompt(mcpUrl),
            labelKey: 'actions.copyPrompt',
            display: 'text',
          },
        },
        {
          titleKey: 'steps.other.address.title',
          bodyKey: 'steps.other.address.body',
          action: {
            kind: 'copy',
            value: mcpUrl,
            labelKey: 'actions.copyAddress',
            display: 'code',
          },
        },
        tryIt(),
      ];
  }
}

/** The short line beside each app in the picker (what kind of app it is). */
export const APP_HINT_KEYS: Record<ConnectAgentAppId, string> = {
  claude: 'appHints.claude',
  chatgpt: 'appHints.chatgpt',
  'claude-code': 'appHints.claudeCode',
  cursor: 'appHints.cursor',
  vscode: 'appHints.vscode',
  other: 'appHints.other',
};

/** App order in the picker: the Claude apps together, then ChatGPT, then the two editors together, then the general instructions. */
export const CONNECT_AGENT_APPS: ConnectAgentAppId[] = [
  'claude',
  'claude-code',
  'chatgpt',
  'cursor',
  'vscode',
  'other',
];

/** Product names are not translated. `other` is translated (`apps.other`). */
export const APP_NAMES: Record<Exclude<ConnectAgentAppId, 'other'>, string> = {
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  'claude-code': 'Claude Code',
  cursor: 'Grok Build (Cursor)',
  vscode: 'VS Code',
};
