import type { McpServer } from '@modelcontextprotocol/server';
import {
  AGENT_GUIDE,
  AGENT_GUIDE_URI,
  PROMPT_ORDER,
  PROMPTS,
  RESOURCES,
} from './descriptions';

/** Resources and prompts that teach a connected app how to work with Hypha. Static. */
export function registerAgentGuide(server: McpServer): void {
  const resource = RESOURCES.agentGuide;
  server.registerResource(
    resource.name,
    AGENT_GUIDE_URI,
    {
      title: resource.title,
      description: resource.description,
      mimeType: 'text/markdown',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/markdown',
          text: AGENT_GUIDE,
        },
      ],
    }),
  );

  for (const name of PROMPT_ORDER) {
    const prompt = PROMPTS[name];
    server.registerPrompt(
      name,
      { title: prompt.title, description: prompt.description },
      () => ({
        messages: [
          {
            role: 'user' as const,
            content: { type: 'text' as const, text: prompt.message },
          },
        ],
      }),
    );
  }
}
