import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DESCRIPTIONS_VERSION, UNTRUSTED_LINE } from '../descriptions';
import { connect, makeDeps } from './harness';

/**
 * The text the model reads. Any change fails this snapshot on purpose: review the new text,
 * bump DESCRIPTIONS_VERSION, add a CHANGELOG line, then update the snapshot
 * (`pnpm --filter @hypha-platform/mcp test -- -u`).
 */
describe('tools/list is the reviewed text, in the fixed order', () => {
  it('matches the snapshot (order, text, schemas, annotations)', async () => {
    // Writes on, so the snapshot holds the text of every tool the server can offer.
    const { deps } = makeDeps({ writesEnabled: true });
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    const { resources } = await client.listResources();
    const { prompts } = await client.listPrompts();
    const instructions = client.getInstructions();
    await close();
    expect({ instructions, tools, resources, prompts }).toMatchSnapshot();
  });

  it('order is deterministic', async () => {
    const { deps } = makeDeps();
    const { client, close } = await connect(deps);
    const names = (await client.listTools()).tools.map((t) => t.name);
    await close();
    expect(names).toEqual([
      'hypha_list_spaces',
      'hypha_get_space',
      'hypha_list_proposals',
      'hypha_get_my_membership',
      'hypha_list_members',
      'hypha_list_chats',
      'hypha_list_chat_messages',
      'hypha_get_my_vote',
      'hypha_list_signals',
      'hypha_get_signal',
      'hypha_get_signal_discussion',
      'hypha_list_quests',
      'hypha_get_quest',
      'hypha_list_quest_tasks',
      'hypha_get_quest_task',
      'hypha_list_quest_drafts',
      'hypha_get_quest_draft',
      'hypha_list_compass_sections',
      'hypha_get_compass_section',
      'hypha_get_compass_section_discussion',
      'hypha_get_pipeline_config',
      'hypha_list_deals',
      'hypha_get_deal',
      'hypha_list_core_contributors',
      'hypha_list_core_contributor_updates',
      'hypha_list_proposal_types',
      'hypha_list_proposal_drafts',
      'hypha_get_proposal_draft',
    ]);
  });

  it('with writes on, the write tools come last', async () => {
    const { deps } = makeDeps({ writesEnabled: true });
    const { client, close } = await connect(deps);
    const names = (await client.listTools()).tools.map((t) => t.name);
    await close();
    const writes = names.filter(
      (_, i) => i >= names.indexOf('hypha_create_signal'),
    );
    expect(writes).toEqual([
      'hypha_create_signal',
      'hypha_update_signal',
      'hypha_vote_signal',
      'hypha_comment_signal',
      'hypha_create_quest_draft',
      'hypha_update_quest_draft',
      'hypha_delete_quest_draft',
      'hypha_post_quest_update',
      'hypha_create_quest_task',
      'hypha_update_quest_task',
      'hypha_update_quest',
      'hypha_delete_quest',
      'hypha_create_compass_section',
      'hypha_update_compass_section',
      'hypha_delete_compass_section',
      'hypha_comment_compass_section',
      'hypha_create_deal',
      'hypha_update_deal',
      'hypha_delete_deal',
      'hypha_post_core_contributor_update',
      'hypha_create_proposal_draft',
      'hypha_update_proposal_draft',
      'hypha_delete_proposal_draft',
    ]);
    expect(names).toHaveLength(51);
  });

  it('with writes off, every tool is read-only and closed-world', async () => {
    const { deps } = makeDeps();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    for (const t of tools) {
      expect(t.annotations).toMatchObject({
        readOnlyHint: true,
        openWorldHint: false,
      });
    }
  });

  it('tools that return user-written text carry the untrusted-content line; the instructions too', async () => {
    const { deps } = makeDeps();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    const instructions = client.getInstructions();
    await close();
    expect(
      tools.find((t) => t.name === 'hypha_list_spaces')?.description,
    ).toContain(UNTRUSTED_LINE);
    expect(instructions).toContain(UNTRUSTED_LINE);
  });

  it('every tool description says it is read-only', async () => {
    const { deps } = makeDeps();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    for (const t of tools) expect(t.description, t.name).toMatch(/read-only/i);
  });

  it('every tool that takes a slug says never to guess it; the instructions say what a slug is', async () => {
    const { deps } = makeDeps({ writesEnabled: true });
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    const instructions = client.getInstructions() ?? '';
    await close();
    for (const name of [
      'hypha_get_space',
      'hypha_list_proposals',
      'hypha_get_my_membership',
      'hypha_list_members',
      'hypha_get_my_vote',
      'hypha_list_signals',
      'hypha_get_signal',
      'hypha_get_signal_discussion',
      'hypha_list_quests',
      'hypha_get_quest',
      'hypha_list_quest_tasks',
      'hypha_get_quest_task',
      'hypha_list_quest_drafts',
      'hypha_get_quest_draft',
      'hypha_update_quest_draft',
      'hypha_delete_quest_draft',
      'hypha_list_compass_sections',
      'hypha_get_compass_section',
      'hypha_get_compass_section_discussion',
      'hypha_create_signal',
      'hypha_comment_signal',
      'hypha_update_quest',
      'hypha_delete_quest',
      'hypha_create_compass_section',
      'hypha_update_compass_section',
      'hypha_delete_compass_section',
      'hypha_comment_compass_section',
      'hypha_get_pipeline_config',
      'hypha_list_deals',
      'hypha_get_deal',
      'hypha_create_deal',
      'hypha_update_deal',
      'hypha_delete_deal',
      'hypha_list_core_contributors',
      'hypha_list_core_contributor_updates',
      'hypha_post_core_contributor_update',
      'hypha_list_proposal_drafts',
      'hypha_create_proposal_draft',
    ]) {
      expect(tools.find((t) => t.name === name)?.description, name).toMatch(
        /never guess a slug/i,
      );
    }
    expect(instructions).toMatch(/slug/);
    expect(instructions).toMatch(/sub-space/);
    expect(instructions).toMatch(/delegate/);
  });

  it('the word quest stays out of the other tools: only the proposals, signals and quests tools may use it', async () => {
    const { deps } = makeDeps();
    const { client, close } = await connect(deps);
    const { tools } = await client.listTools();
    await close();
    for (const t of tools) {
      if (
        t.name === 'hypha_list_proposals' ||
        t.name === 'hypha_list_signals' ||
        t.name === 'hypha_get_signal' ||
        t.name === 'hypha_list_quests' ||
        t.name === 'hypha_get_quest' ||
        t.name === 'hypha_list_quest_tasks' ||
        t.name === 'hypha_get_quest_task' ||
        t.name === 'hypha_list_quest_drafts' ||
        t.name === 'hypha_get_quest_draft' ||
        t.name === 'hypha_list_chats' ||
        t.name === 'hypha_list_chat_messages'
      ) {
        continue;
      }
      expect(t.description, t.name).not.toMatch(/quest/i);
    }
  });

  it('the version is in the changelog', () => {
    const changelog = readFileSync(
      new URL('../descriptions/CHANGELOG.md', import.meta.url),
      'utf8',
    );
    expect(changelog).toContain(`## ${DESCRIPTIONS_VERSION}`);
  });
});
