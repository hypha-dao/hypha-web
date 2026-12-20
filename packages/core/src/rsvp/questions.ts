/**
 * The questions of the RSVP form (#3086). Answers are stored as JSON, so this list is what
 * gives them a shape: an answer to a key that is not here is refused. All are optional. The
 * page translates each key and option; only these ids are stored, so never reuse one with
 * another meaning.
 */
export type RsvpQuestion =
  | { key: string; type: 'text'; maxLength: number }
  | { key: string; type: 'single'; options: readonly string[] }
  | { key: string; type: 'multiple'; options: readonly string[] }
  | { key: string; type: 'scale'; min: number; max: number };

export const DEFAULT_RSVP_QUESTIONS: readonly RsvpQuestion[] = [
  {
    key: 'domains',
    type: 'multiple',
    options: [
      'community_commons',
      'business_teams',
      'cooperatives_daos',
      'energy_regeneration',
      'civic_local_government',
      'culture_arts_festivals',
      'wellbeing_care',
      'capital_philanthropy',
      'something_else',
    ],
  },
  { key: 'why_here', type: 'text', maxLength: 500 },
  { key: 'earlier_spaces', type: 'text', maxLength: 300 },
  {
    key: 'frontiers',
    type: 'multiple',
    options: [
      'signals',
      'collective_intelligence',
      'sense_making',
      'open_agreements',
      'value_flows',
      'human_judgment',
      'action_realization',
      'impact_feedback',
    ],
  },
  { key: 'journey', type: 'scale', min: 0, max: 10 },
  {
    key: 'whats_next',
    type: 'single',
    options: [
      'gathering_information',
      'ready_to_experiment',
      'explore_deploying',
    ],
  },
  { key: 'invited_by', type: 'text', maxLength: 200 },
];

/** Events whose questions differ from the default, by event slug. */
const QUESTIONS_BY_EVENT: ReadonlyMap<string, readonly RsvpQuestion[]> =
  new Map();

export function rsvpQuestionsFor(eventSlug: string): readonly RsvpQuestion[] {
  return QUESTIONS_BY_EVENT.get(eventSlug) ?? DEFAULT_RSVP_QUESTIONS;
}
