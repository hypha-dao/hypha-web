import { describe, expect, it } from 'vitest';
import {
  getProposalCatalogEntry,
  pickOptionalDiscoveryPrompts,
  orderFieldsForDiscovery,
  buildResubmitPayload,
  validatePrepareInput,
} from '../proposal-catalog';
import { buildGuidanceResponse } from '../proposal-guidance';

describe('proposal discovery — change_voting_method', () => {
  const entry = getProposalCatalogEntry('change_voting_method')!;

  it('defers quorum and voting period to chain defaults in prepare (not chat)', () => {
    const prompts = orderFieldsForDiscovery(
      pickOptionalDiscoveryPrompts(entry, { voting_method: '1m1v' }),
    );
    const keys = prompts.map((field) => field.key);
    expect(keys).not.toContain('quorum_percent');
    expect(keys).not.toContain('unity_percent');
    expect(keys).not.toContain('auto_execution');
    expect(keys).not.toContain('voting_duration_seconds');
  });

  it('starts with title (form order top-to-bottom)', () => {
    const guidance = buildGuidanceResponse({
      proposalType: 'change_voting_method',
      collectedFields: {},
    });
    expect(guidance.ok).toBe(true);
    if (!guidance.ok) return;
    expect(guidance.next_question_field).toBe('title');
    expect(guidance.remaining_field_order?.[0]).toBe('title');
  });

  it('asks voting method after title and description', () => {
    const guidance = buildGuidanceResponse({
      proposalType: 'change_voting_method',
      collectedFields: {
        title: 'Change Voting Method',
        description: 'Switch to one member one vote.',
      },
    });
    expect(guidance.ok).toBe(true);
    if (!guidance.ok) return;
    expect(guidance.next_question_field).toBe('voting_method');
    expect(guidance.interaction_hint).toMatch(/list EVERY option/i);
    expect(guidance.form_sync?.call_prepare_governance_proposal).toBe(true);
    expect(guidance.filled_fields).toEqual(['title', 'description']);
  });

  it('does not re-ask filled fields', () => {
    const guidance = buildGuidanceResponse({
      proposalType: 'change_voting_method',
      collectedFields: {
        title: 'Change Voting Method',
        description: 'Switch to one member one vote.',
        voting_method: '1m1v',
      },
    });
    expect(guidance.ok).toBe(true);
    if (!guidance.ok) return;
    expect(guidance.filled_fields).toContain('title');
    expect(guidance.filled_fields).toContain('voting_method');
    expect(guidance.remaining_field_order).not.toContain('title');
    expect(guidance.ready_to_publish).toBe(false);
    expect(guidance.pending_prepare_all_fields).toBe(true);
  });

  it('still defers governance tuning for contribution proposals', () => {
    const contribution = getProposalCatalogEntry('contribution')!;
    const prompts = pickOptionalDiscoveryPrompts(contribution, {});
    const keys = prompts.map((field) => field.key);
    expect(keys).not.toContain('quorum_percent');
    expect(keys).not.toContain('voting_duration_seconds');
  });
});

describe('proposal discovery — change_entry_method', () => {
  it('starts with title then entry method', () => {
    const guidance = buildGuidanceResponse({
      proposalType: 'change_entry_method',
      collectedFields: {},
    });
    expect(guidance.ok).toBe(true);
    if (!guidance.ok) return;
    expect(guidance.next_question_field).toBe('title');
  });

  it('requires listing all entry options before recommendation', () => {
    const guidance = buildGuidanceResponse({
      proposalType: 'change_entry_method',
      collectedFields: {
        title: 'Change Entry Method',
        description: 'Open the space to everyone.',
      },
    });
    expect(guidance.ok).toBe(true);
    if (!guidance.ok) return;
    expect(guidance.next_question_field).toBe('entry_method');
    expect(guidance.interaction_hint).toMatch(/Open Access/i);
    expect(guidance.interaction_hint).toMatch(/Invite Request/i);
    expect(guidance.interaction_hint).toMatch(/Token Based/i);
  });

  it('uses localized entry option labels for French', () => {
    const guidance = buildGuidanceResponse({
      proposalType: 'change_entry_method',
      collectedFields: {
        title: "Changer la méthode d'entrée",
        description: "Ouvrir l'espace à tous.",
      },
      locale: 'fr',
    });
    expect(guidance.ok).toBe(true);
    if (!guidance.ok) return;
    expect(guidance.interaction_hint).toMatch(/Accès ouvert/i);
    expect(guidance.interaction_hint).toMatch(/Demande d'invitation/i);
    expect(guidance.interaction_hint).toMatch(/Basé sur des tokens/i);
    expect(guidance.interaction_hint).not.toMatch(/Open Access/i);
  });

  it('fast-paths to prepare when entry method is accepted — no title re-ask', () => {
    const guidance = buildGuidanceResponse({
      proposalType: 'change_entry_method',
      collectedFields: { entry_method: 'open_access' },
    });
    expect(guidance.ok).toBe(true);
    if (!guidance.ok) return;
    expect(guidance.step_mode).toBe('prepare_now');
    expect(guidance.next_question_field).toBeNull();
    expect(guidance.pending_prepare_all_fields).toBe(true);
    expect(guidance.ready_to_publish).toBe(false);
    expect(guidance.effective_collected_fields).toMatchObject({
      entry_method: 'open_access',
      title: 'Change Entry Method to Open Access',
    });
    expect(guidance.walkthrough_hint).toMatch(/prepare_governance_proposal/i);
    expect(guidance.walkthrough_hint).toMatch(/does that sound good/i);
    expect(guidance.form_sync?.call_prepare_governance_proposal).toBe(true);
  });

  it('does not mark ready_to_publish before the form is open', () => {
    const guidance = buildGuidanceResponse({
      proposalType: 'change_entry_method',
      collectedFields: {
        entry_method: 'open_access',
        title: 'Change Entry Method to Open Access',
        description: 'Open membership for everyone.',
      },
    });
    expect(guidance.ok).toBe(true);
    if (!guidance.ok) return;
    expect(guidance.ready_to_publish).toBe(false);
    expect(guidance.pending_prepare_all_fields).toBe(true);
  });

  it('prepare_now when title accepted before form open (issue new token)', () => {
    const guidance = buildGuidanceResponse({
      proposalType: 'issue_new_token',
      collectedFields: { title: 'Issue New Token' },
    });
    expect(guidance.ok).toBe(true);
    if (!guidance.ok) return;
    expect(guidance.step_mode).toBe('prepare_now');
    expect(guidance.prepare_now_reason).toBe('title_accepted');
    expect(guidance.next_question_field).toBeNull();
    expect(guidance.walkthrough_hint).toMatch(/Do NOT ask/i);
    expect(guidance.form_sync?.call_prepare_governance_proposal).toBe(true);
  });
});

describe('proposal discovery — issue_new_token', () => {
  it('follows form order: title, description, token type, name, symbol', () => {
    const empty = buildGuidanceResponse({
      proposalType: 'issue_new_token',
      collectedFields: {},
    });
    expect(empty.ok).toBe(true);
    if (!empty.ok) return;
    expect(empty.next_question_field).toBe('title');
    expect(empty.ready_to_publish).toBe(false);

    const afterTitleDesc = buildGuidanceResponse({
      proposalType: 'issue_new_token',
      collectedFields: {
        title: 'Issue New Token',
        description: 'Create a utility token for the space.',
      },
    });
    expect(afterTitleDesc.ok).toBe(true);
    if (!afterTitleDesc.ok) return;
    expect(afterTitleDesc.next_question_field).toBe('token_type');
    expect(afterTitleDesc.next_question).toMatch(/Never ask about supply/i);

    const afterType = buildGuidanceResponse({
      proposalType: 'issue_new_token',
      collectedFields: {
        title: 'Issue New Token',
        description: 'Create a utility token.',
        token_type: 'utility',
      },
    });
    expect(afterType.ok).toBe(true);
    if (!afterType.ok) return;
    expect(afterType.next_question_field).toBe('token_name');
  });

  it('is not ready until token type, name, and symbol are collected', () => {
    const entry = getProposalCatalogEntry('issue_new_token')!;
    expect(entry.requiredFields.map((f) => f.key)).toEqual([
      'title',
      'description',
      'token_type',
      'token_name',
      'token_symbol',
    ]);

    const partial = buildGuidanceResponse({
      proposalType: 'issue_new_token',
      collectedFields: {
        title: 'Issue New Token',
        description: 'Create a token.',
        token_type: 'utility',
      },
    });
    expect(partial.ok).toBe(true);
    if (!partial.ok) return;
    expect(partial.ready_to_publish).toBe(false);

    const complete = buildGuidanceResponse({
      proposalType: 'issue_new_token',
      collectedFields: {
        title: 'Issue New Token',
        description: 'Create a token.',
        token_type: 'utility',
        token_name: 'TOK',
        token_symbol: 'TOK',
      },
    });
    expect(complete.ok).toBe(true);
    if (!complete.ok) return;
    expect(complete.remaining_field_order).toEqual([]);
    expect(complete.ready_to_publish).toBe(false);
    expect(complete.pending_prepare_all_fields).toBe(true);
  });

  it('defers max supply to the form (Advanced toggle — not basic fields)', () => {
    const entry = getProposalCatalogEntry('issue_new_token')!;
    const prompts = orderFieldsForDiscovery(
      pickOptionalDiscoveryPrompts(entry, {
        title: 'Issue New Token',
        description: 'Create a token.',
        token_type: 'utility',
        token_name: 'TOK',
        token_symbol: 'TOK',
      }),
    );
    const keys = prompts.map((field) => field.key);
    expect(keys).not.toContain('max_supply');
    expect(keys).not.toContain('quorum_percent');
  });

  it('maps Core Contributor fields into coreContributorForm resubmit payload', () => {
    const entry = getProposalCatalogEntry('core_contributor')!;
    expect(entry.documentLabel).toBe('Core Contributor');
    expect(entry.templateSegment).toBe('core-contributor');
    const payload = buildResubmitPayload(entry, {
      proposal_type: 'core_contributor',
      space_slug: 'test-space',
      title: 'Core Contributor',
      description: 'Propose a steward role.',
      proposal_fields: {
        recipient: '0x1111111111111111111111111111111111111111',
        role_title: 'Community steward',
        duration_value: 6,
        duration_unit: 'months',
        time_commitment_percent: 50,
        compensation_period: 'month',
        payouts: [
          {
            amount: '500',
            token: '0x2222222222222222222222222222222222222222',
          },
        ],
        responsibilities: ['Host weekly calls', 'Onboard members'],
      },
    });
    expect(payload.coreContributorForm).toEqual({
      recipient: '0x1111111111111111111111111111111111111111',
      roleTitle: 'Community steward',
      durationValue: 6,
      durationUnit: 'months',
      timeCommitmentPercent: 50,
      compensationPeriod: 'month',
      payouts: [
        { amount: '500', token: '0x2222222222222222222222222222222222222222' },
      ],
      responsibilities: [
        { text: 'Host weekly calls' },
        { text: 'Onboard members' },
      ],
    });
  });

  it('parses a Core Contributor payouts JSON string and rejects garbage', () => {
    const entry = getProposalCatalogEntry('core_contributor')!;
    const parsed = buildResubmitPayload(entry, {
      proposal_type: 'core_contributor',
      space_slug: 'test-space',
      title: 'Core Contributor',
      description: 'Propose a steward role.',
      proposal_fields: {
        recipient: '0x1111111111111111111111111111111111111111',
        payouts:
          '[{"amount":"500","token":"0x2222222222222222222222222222222222222222"}]',
      },
    });
    expect(parsed.coreContributorForm).toEqual({
      recipient: '0x1111111111111111111111111111111111111111',
      payouts: [
        {
          amount: '500',
          token: '0x2222222222222222222222222222222222222222',
        },
      ],
    });

    const rejected = buildResubmitPayload(entry, {
      proposal_type: 'core_contributor',
      space_slug: 'test-space',
      title: 'Core Contributor',
      description: 'Propose a steward role.',
      proposal_fields: {
        recipient: '0x1111111111111111111111111111111111111111',
        payouts: 'not-json',
      },
    });
    expect(rejected.coreContributorForm).toEqual({
      recipient: '0x1111111111111111111111111111111111111111',
    });
  });

  describe('Core Contributor time commitment', () => {
    const entry = getProposalCatalogEntry('core_contributor')!;
    const prepare = (proposal_fields: Record<string, unknown>) => ({
      proposal_type: 'core_contributor',
      space_slug: 'test-space',
      title: 'Core Contributor',
      description: 'Propose a steward role.',
      proposal_fields,
    });

    it('is an optional percent field in the basics section', () => {
      const field = entry.optionalFields.find(
        (item) => item.key === 'time_commitment_percent',
      );
      expect(field).toMatchObject({
        required: false,
        fieldType: 'percent',
        formSection: 'basics',
      });
      expect(entry.requiredFields.map((item) => item.key)).not.toContain(
        'time_commitment_percent',
      );
    });

    it('stays valid without it, so a client that never sends it keeps working', () => {
      const input = prepare({ role_title: 'Community steward' });
      expect(validatePrepareInput(entry, input)).toBeNull();
      const form = buildResubmitPayload(entry, input)
        .coreContributorForm as Record<string, unknown>;
      expect(form).toEqual({ roleTitle: 'Community steward' });
      expect(Object.keys(form)).not.toContain('timeCommitmentPercent');
    });

    it.each([
      [1, 1],
      [100, 100],
      ['1', 1],
      ['100', 100],
    ])('accepts %j and fills the form with %s', (given, expected) => {
      const input = prepare({ time_commitment_percent: given });
      expect(validatePrepareInput(entry, input)).toBeNull();
      expect(buildResubmitPayload(entry, input).coreContributorForm).toEqual({
        timeCommitmentPercent: expected,
      });
    });

    it.each([[0], [101], [-5], [50.5], ['50.5'], ['abc'], ['50%'], [true]])(
      'refuses %j and never puts it in the form',
      (given) => {
        const input = prepare({
          role_title: 'Community steward',
          time_commitment_percent: given,
        });
        expect(validatePrepareInput(entry, input)).toBe(
          'time_commitment_percent must be a whole number from 1 to 100.',
        );
        expect(buildResubmitPayload(entry, input).coreContributorForm).toEqual({
          roleTitle: 'Community steward',
        });
      },
    );

    it.each([[null], ['']])('reads %j as not given', (given) => {
      const input = prepare({
        role_title: 'Community steward',
        time_commitment_percent: given,
      });
      expect(validatePrepareInput(entry, input)).toBeNull();
      expect(buildResubmitPayload(entry, input).coreContributorForm).toEqual({
        roleTitle: 'Community steward',
      });
    });
  });

  it('maps token fields into issueNewTokenForm resubmit payload', () => {
    const entry = getProposalCatalogEntry('issue_new_token')!;
    const payload = buildResubmitPayload(entry, {
      proposal_type: 'issue_new_token',
      space_slug: 'test-space',
      title: 'Issue New Token',
      description: 'Create a utility token for the space.',
      proposal_fields: {
        token_type: 'utility',
        token_name: 'TOK',
        token_symbol: 'TOK',
        max_supply: 0,
      },
    });
    expect(payload.issueNewTokenForm).toEqual({
      type: 'utility',
      name: 'TOK',
      symbol: 'TOK',
      maxSupply: 0,
      enableLimitedSupply: false,
    });
  });
});

describe('buildResubmitPayload partial updates', () => {
  it('omits placeholder title/description and default autoExecution on partial prepare', () => {
    const entry = getProposalCatalogEntry('change_voting_method')!;
    const payload = buildResubmitPayload(
      entry,
      {
        proposal_type: 'change_voting_method',
        space_slug: 'test-space',
        title: 'Governance proposal',
        description:
          'Prepared with Hypha AI — review and edit on the form before publishing.',
        proposal_fields: { voting_method: '1m1v' },
      },
      { isPartial: true },
    );
    expect(payload.title).toBeUndefined();
    expect(payload.description).toBeUndefined();
    expect(payload.autoExecution).toBeUndefined();
    expect(payload.votingMethod).toBe('1m1v');
  });

  it('normalizes voting duration to dropdown options', () => {
    const entry = getProposalCatalogEntry('change_voting_method')!;
    const payload = buildResubmitPayload(entry, {
      proposal_type: 'change_voting_method',
      space_slug: 'test-space',
      title: 'Voting change',
      description: 'Update voting duration for the space.',
      proposal_fields: {
        auto_execution: false,
        voting_duration_seconds: 250000,
      },
    });
    expect(payload.votingDuration).toBe(259200);
  });
});
