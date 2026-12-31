import { z } from 'zod';

import { proposalFormSchema } from '../governance/proposal-form-schemas';
import { createAgreementFiles } from '../governance/validation';
import { getProposalDraftType } from './registry';
import type { ProposalDraftTypeKey } from './types';

/**
 * What a draft's payload is and how it is checked. A payload is the create form's values as
 * JSON. The app's own autosave stores whatever the form holds (the form validates on submit);
 * a draft written through a feature function (an AI app) has every field it names checked with
 * the form's own schema, so what is stored always opens cleanly in the form.
 */

/**
 * Form fields Hypha sets itself: never part of a draft. Most are set by the server. The last
 * is set by the page each time the form opens: the token forms copy the whole list of spaces
 * into it so that submitting can look spaces up. It is not something the person wrote, it is
 * read again from live data on every open, and with it a draft would be larger than a draft
 * may be.
 */
export const PROPOSAL_DRAFT_SERVER_FIELDS: readonly string[] = [
  'spaceId',
  'creatorId',
  'slug',
  'web3ProposalId',
  'label',
  'state',
  'spacesForWhitelistResolution',
];

/** The list keeps this much of the title (as quest drafts do). */
export const PROPOSAL_DRAFT_TITLE_MAX = 160;

/** A payload larger than this, as JSON text, is refused. */
export const PROPOSAL_DRAFT_PAYLOAD_MAX_BYTES = 200_000;

/**
 * A stored draft never grows past this, as the database writes it. Field-by-field changes are
 * each under the cap above; this bounds what they can add up to. The database writes JSON with
 * more spaces than a client does, hence the room.
 */
export const PROPOSAL_DRAFT_STORED_MAX_BYTES =
  PROPOSAL_DRAFT_PAYLOAD_MAX_BYTES * 2;

export type ProposalDraftIssue = {
  /** Dotted path of the field, for example `payouts.0.amount`. */
  path: string;
  message: string;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

/** A schema with its refinements, preprocessors, defaults and optional wrappers removed. */
function unwrap(schema: z.ZodTypeAny): z.ZodTypeAny {
  let current = schema;
  for (;;) {
    if (current instanceof z.ZodEffects) current = current.innerType();
    else if (current instanceof z.ZodOptional) current = current.unwrap();
    else if (current instanceof z.ZodNullable) current = current.unwrap();
    else if (current instanceof z.ZodDefault) current = current.removeDefault();
    else if (current instanceof z.ZodBranded) current = current.unwrap();
    else if (current instanceof z.ZodReadonly) current = current.unwrap();
    else if (current instanceof z.ZodLazy) current = current.schema;
    else if (current instanceof z.ZodPipeline) current = current._def.in;
    else return current;
  }
}

/** Whether a value may be left out of an object with this schema. */
function isOptional(schema: z.ZodTypeAny): boolean {
  return schema.isOptional();
}

/**
 * The object behind a create form's schema: the fields the form holds, with the form-wide
 * refinements (the checks that compare one field with another) removed.
 */
export function proposalFormObjectSchema(
  type: ProposalDraftTypeKey,
): z.AnyZodObject {
  const schema = unwrap(proposalFormSchema(type));
  if (!(schema instanceof z.ZodObject)) {
    throw new Error(`The ${type} form schema is not an object`);
  }
  return schema;
}

/** The names of the fields a draft of this type may hold. */
export function proposalDraftFieldNames(type: ProposalDraftTypeKey): string[] {
  return Object.keys(proposalFormObjectSchema(type).shape).filter(
    (name) => !PROPOSAL_DRAFT_SERVER_FIELDS.includes(name),
  );
}

/**
 * A file picked in the browser (`z.custom<File>(…)`, which is a refinement over `any`): a draft
 * is JSON and cannot hold one. A field that takes a file or a URL takes the URL.
 */
function isFileSchema(schema: z.ZodTypeAny): boolean {
  return schema instanceof z.ZodEffects && unwrap(schema) instanceof z.ZodAny;
}

/** A slot the form checks nothing on (`z.custom<File>()` with no test), or a list of them. */
function takesAnything(schema: z.ZodTypeAny): boolean {
  let current = schema;
  for (let depth = 0; depth < 8; depth += 1) {
    if (current instanceof z.ZodOptional) current = current.unwrap();
    else if (current instanceof z.ZodNullable) current = current.unwrap();
    else if (current instanceof z.ZodDefault) current = current.removeDefault();
    else break;
  }
  if (current instanceof z.ZodAny || current instanceof z.ZodUnknown) {
    return true;
  }
  return current instanceof z.ZodArray && takesAnything(current.element);
}

const FILE_ONLY_FIELD = z.custom<never>(() => false, {
  message: 'This field takes a file. Add it in Hypha.',
});

/**
 * The schema one field of a draft is checked with: the form's own. The one exception is a file
 * field the form does not check at all, which would let anything be stored. A draft is JSON,
 * so there the field takes what the same field takes in every other form: the address of a
 * file that is already uploaded.
 */
function draftFieldSchema(name: string, schema: z.ZodTypeAny): z.ZodTypeAny {
  if (!takesAnything(schema)) return schema;
  const shared = (createAgreementFiles as Record<string, z.ZodTypeAny>)[name];
  return shared ?? FILE_ONLY_FIELD.optional();
}

/** How one field of a create form looks, for a client that has to fill it. */
export type ProposalFieldShape = {
  type:
    | 'string'
    | 'number'
    | 'boolean'
    | 'date'
    | 'enum'
    | 'array'
    | 'object'
    | 'union'
    | 'unknown';
  /** Allowed values of an `enum`. */
  values?: Array<string | number | boolean>;
  /** Plain-language limits, for example `at most 50 characters`. */
  rules?: string[];
  /** The shape of each item of an `array`. */
  items?: ProposalFieldShape;
  /** The fields of an `object`. */
  fields?: ProposalFieldSpec[];
  /** The alternatives of a `union`. */
  anyOf?: ProposalFieldShape[];
};

export type ProposalFieldSpec = ProposalFieldShape & {
  name: string;
  required: boolean;
};

function stringRules(schema: z.ZodString): string[] {
  const rules: string[] = [];
  for (const check of schema._def.checks) {
    if (check.kind === 'min' && check.value > 0)
      rules.push(
        check.value === 1 ? 'not empty' : `at least ${check.value} characters`,
      );
    else if (check.kind === 'max')
      rules.push(`at most ${check.value} characters`);
    else if (check.kind === 'length')
      rules.push(`exactly ${check.value} characters`);
    else if (check.kind === 'url') rules.push('a URL');
    else if (check.kind === 'email') rules.push('an email address');
    else if (check.kind === 'regex')
      rules.push(`matches ${check.regex.source}`);
  }
  return rules;
}

function numberRules(schema: z.ZodNumber): string[] {
  const rules: string[] = [];
  for (const check of schema._def.checks) {
    if (check.kind === 'int') rules.push('a whole number');
    else if (check.kind === 'min')
      rules.push(
        `${check.inclusive ? 'at least' : 'greater than'} ${check.value}`,
      );
    else if (check.kind === 'max')
      rules.push(`${check.inclusive ? 'at most' : 'less than'} ${check.value}`);
    else if (check.kind === 'multipleOf')
      rules.push(`a multiple of ${check.value}`);
  }
  return rules;
}

function withRules(
  shape: ProposalFieldShape,
  rules: string[],
): ProposalFieldShape {
  return rules.length > 0 ? { ...shape, rules } : shape;
}

/** The shape of a schema node, as a client has to send it (JSON). */
export function describeProposalFieldShape(
  schema: z.ZodTypeAny,
  depth = 0,
): ProposalFieldShape {
  const inner = unwrap(schema);
  if (depth > 8) return { type: 'unknown' };
  if (inner instanceof z.ZodString)
    return withRules({ type: 'string' }, stringRules(inner));
  if (inner instanceof z.ZodNumber || inner instanceof z.ZodBigInt)
    return inner instanceof z.ZodNumber
      ? withRules({ type: 'number' }, numberRules(inner))
      : { type: 'number' };
  if (inner instanceof z.ZodBoolean) return { type: 'boolean' };
  if (inner instanceof z.ZodDate)
    return { type: 'date', rules: ['an ISO 8601 date-time string'] };
  if (inner instanceof z.ZodEnum)
    return { type: 'enum', values: [...inner.options] };
  if (inner instanceof z.ZodNativeEnum)
    return {
      type: 'enum',
      values: Object.entries(inner.enum as Record<string, string | number>)
        // A numeric TypeScript enum also maps each number back to its name.
        .filter(([key]) => Number.isNaN(Number(key)))
        .map(([, value]) => value),
    };
  if (inner instanceof z.ZodLiteral)
    return { type: 'enum', values: [inner.value] };
  if (inner instanceof z.ZodArray) {
    const rules: string[] = [];
    if (inner._def.minLength)
      rules.push(`at least ${inner._def.minLength.value} items`);
    if (inner._def.maxLength)
      rules.push(`at most ${inner._def.maxLength.value} items`);
    if (inner._def.exactLength)
      rules.push(`exactly ${inner._def.exactLength.value} items`);
    return withRules(
      {
        type: 'array',
        items: describeProposalFieldShape(inner.element, depth + 1),
      },
      rules,
    );
  }
  if (inner instanceof z.ZodObject)
    return {
      type: 'object',
      fields: Object.entries(inner.shape as z.ZodRawShape).map(
        ([name, field]) => ({
          name,
          required: !isOptional(field),
          ...describeProposalFieldShape(field, depth + 1),
        }),
      ),
    };
  if (inner instanceof z.ZodUnion || inner instanceof z.ZodDiscriminatedUnion) {
    const options = (
      inner instanceof z.ZodUnion
        ? (inner.options as z.ZodTypeAny[])
        : [...(inner.options as Iterable<z.ZodTypeAny>)]
    )
      // A file picked in the browser cannot be sent as JSON: only the other forms count.
      .filter((option) => !isFileSchema(option))
      .map((option) => describeProposalFieldShape(option, depth + 1));
    if (options.length === 1) return options[0]!;
    return { type: 'union', anyOf: options };
  }
  return { type: 'unknown' };
}

/**
 * Every field a draft of this type may hold, with whether the form needs it before it can be
 * submitted. A draft may leave any of them out.
 */
export function describeProposalDraftFields(
  type: ProposalDraftTypeKey,
): ProposalFieldSpec[] {
  const shape = proposalFormObjectSchema(type).shape as z.ZodRawShape;
  return proposalDraftFieldNames(type).map((name) => ({
    name,
    required: !isOptional(shape[name]!),
    ...describeProposalFieldShape(draftFieldSchema(name, shape[name]!)),
  }));
}

/**
 * Dates travel as ISO strings in a stored draft; the form's schema and its date pickers hold
 * `Date` values. Returns the value with every string that sits where the schema holds a date
 * turned back into a `Date`. Anything else is returned as it is.
 */
export function reviveProposalDraftDates(
  schema: z.ZodTypeAny,
  value: unknown,
  depth = 0,
): unknown {
  if (value === null || value === undefined || depth > 12) return value;
  const inner = unwrap(schema);
  if (inner instanceof z.ZodDate) {
    if (typeof value !== 'string') return value;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date;
  }
  if (inner instanceof z.ZodArray) {
    return Array.isArray(value)
      ? value.map((item) =>
          reviveProposalDraftDates(inner.element, item, depth + 1),
        )
      : value;
  }
  if (inner instanceof z.ZodObject) {
    if (!isPlainObject(value)) return value;
    const shape = inner.shape as z.ZodRawShape;
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        shape[key]
          ? reviveProposalDraftDates(shape[key]!, item, depth + 1)
          : item,
      ]),
    );
  }
  if (inner instanceof z.ZodUnion) {
    // The first alternative that changes the value wins: a date among them takes the string.
    for (const option of inner.options as z.ZodTypeAny[]) {
      const revived = reviveProposalDraftDates(option, value, depth + 1);
      if (revived !== value) return revived;
    }
  }
  return value;
}

/** A stored payload, ready for the create form of its type (dates as `Date`). */
export function proposalDraftFormValues(
  type: ProposalDraftTypeKey,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  let object: z.AnyZodObject;
  try {
    object = proposalFormObjectSchema(type);
  } catch {
    return payload;
  }
  const shape = object.shape as z.ZodRawShape;
  return Object.fromEntries(
    Object.entries(payload)
      .filter(([name]) => !PROPOSAL_DRAFT_SERVER_FIELDS.includes(name))
      .map(([name, value]) => [
        name,
        shape[name] ? reviveProposalDraftDates(shape[name]!, value) : value,
      ]),
  );
}

/** What JSON keeps of a value: `undefined`, functions and files are gone, dates are strings. */
function toJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value ?? null)) as unknown;
}

/** The title a list shows for a payload. */
export function proposalDraftTitle(payload: Record<string, unknown>): string {
  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  // By character, never mid-pair.
  return Array.from(title).slice(0, PROPOSAL_DRAFT_TITLE_MAX).join('');
}

export type StoredPayloadResult =
  | { ok: true; payload: Record<string, unknown>; title: string }
  | { ok: false; issues: ProposalDraftIssue[] };

function tooLarge(payload: Record<string, unknown>): boolean {
  return (
    new TextEncoder().encode(JSON.stringify(payload)).length >
    PROPOSAL_DRAFT_PAYLOAD_MAX_BYTES
  );
}

/**
 * The payload the app's own autosave stores: the form's values as they are, minus the fields
 * the server sets. The form may hold half-typed values, so nothing is checked against the
 * schema here; the form does that when the person submits.
 */
export function storableFormPayload(input: unknown): StoredPayloadResult {
  if (!isPlainObject(input)) {
    return {
      ok: false,
      issues: [{ path: '', message: 'The draft must be an object.' }],
    };
  }
  const json = toJson(input);
  if (!isPlainObject(json)) {
    return {
      ok: false,
      issues: [{ path: '', message: 'The draft must be an object.' }],
    };
  }
  const payload = Object.fromEntries(
    Object.entries(json).filter(
      ([name]) => !PROPOSAL_DRAFT_SERVER_FIELDS.includes(name),
    ),
  );
  if (tooLarge(payload)) {
    return {
      ok: false,
      issues: [{ path: '', message: 'The draft is too large.' }],
    };
  }
  return { ok: true, payload, title: proposalDraftTitle(payload) };
}

/** A path segment as it may be shown: a field name or an index, never free text from the input. */
function safeSegment(segment: string | number): string {
  const text = String(segment);
  return /^[A-Za-z0-9_-]{1,64}$/.test(text) ? text : '?';
}

function issuePath(prefix: string, path: Array<string | number>): string {
  return [prefix, ...path].map(safeSegment).join('.');
}

/**
 * What an issue says, without repeating the value that was sent: Zod's own text for a wrong
 * choice quotes it, so those are rewritten from what the schema allows.
 */
function issueMessage(issue: z.ZodIssue): string {
  switch (issue.code) {
    case 'invalid_enum_value':
      return `Must be one of: ${issue.options.join(', ')}.`;
    case 'invalid_union_discriminator':
      return `Must be one of: ${issue.options.map(String).join(', ')}.`;
    case 'invalid_literal':
      return `Must be ${JSON.stringify(issue.expected)}.`;
    case 'unrecognized_keys':
      return 'Has a field the form does not have.';
    case 'invalid_union':
      return 'Fits none of the allowed shapes.';
    default:
      return issue.message;
  }
}

const FILE_ONLY_MESSAGE = 'Please upload a valid file';

/**
 * Zod reports a value that fits no alternative of a union as one "Invalid input". The
 * alternatives' own messages say what is wrong, so they are reported instead: those of the
 * alternative that came closest (fewest problems), never the file alternative's.
 */
function readableIssues(issues: z.ZodIssue[]): z.ZodIssue[] {
  return issues.flatMap((issue) => {
    if (issue.code !== 'invalid_union') return [issue];
    const candidates = issue.unionErrors
      .map((error) => readableIssues(error.issues))
      .filter(
        (list) =>
          list.length > 0 &&
          !list.some((item) => item.message === FILE_ONLY_MESSAGE),
      )
      .sort((a, b) => a.length - b.length);
    return candidates[0] ?? [issue];
  });
}

export type CheckedFieldsResult =
  | {
      ok: true;
      /** The fields that were given, as the form's schema returns them. */
      fields: Record<string, unknown>;
      /** Fields given as `null`: the draft should no longer hold them. */
      cleared: string[];
    }
  | { ok: false; issues: ProposalDraftIssue[] };

/**
 * Checks the fields a client names for a draft of one type, each with the form's own schema for
 * that field. A draft may leave any field out, so nothing is required here; a field that is
 * given must be right. A field given as `null` is cleared. A name the form does not have is
 * refused, so a typo is never stored as if it were content.
 */
export function checkProposalDraftFields(
  type: ProposalDraftTypeKey,
  input: unknown,
): CheckedFieldsResult {
  if (!isPlainObject(input)) {
    return {
      ok: false,
      issues: [{ path: '', message: 'The fields must be an object.' }],
    };
  }
  const shape = proposalFormObjectSchema(type).shape as z.ZodRawShape;
  const names = proposalDraftFieldNames(type);
  const issues: ProposalDraftIssue[] = [];
  const fields: Record<string, unknown> = {};
  const cleared: string[] = [];

  for (const [name, raw] of Object.entries(input)) {
    if (PROPOSAL_DRAFT_SERVER_FIELDS.includes(name)) {
      issues.push({
        path: name,
        message: 'Hypha sets this field itself; leave it out.',
      });
      continue;
    }
    if (!names.includes(name)) {
      issues.push({
        path: safeSegment(name),
        message: `A ${type} proposal has no such field. Its fields are: ${names.join(
          ', ',
        )}.`,
      });
      continue;
    }
    if (raw === undefined) continue;
    if (raw === null) {
      cleared.push(name);
      continue;
    }
    const schema = draftFieldSchema(name, shape[name]!);
    const parsed = schema.safeParse(reviveProposalDraftDates(schema, raw));
    if (!parsed.success) {
      for (const issue of readableIssues(parsed.error.issues)) {
        issues.push({
          path: issuePath(name, issue.path),
          message: issueMessage(issue),
        });
      }
      continue;
    }
    const value = toJson(parsed.data);
    if (value === null) cleared.push(name);
    else fields[name] = value;
  }

  if (issues.length > 0) return { ok: false, issues };
  if (tooLarge(fields)) {
    return {
      ok: false,
      issues: [{ path: '', message: 'The draft is too large.' }],
    };
  }
  return { ok: true, fields, cleared };
}

/**
 * What the create form would still ask for before this draft could be submitted: the form's
 * whole schema run on the draft, with the fields the server sets filled in. Empty when the form
 * would accept it as it is. The form also checks against live data (balances, membership) when
 * the person submits; those checks are not part of this.
 */
export function proposalDraftOpenIssues(
  type: ProposalDraftTypeKey,
  payload: Record<string, unknown>,
): ProposalDraftIssue[] {
  const schema = proposalFormSchema(type);
  const candidate = {
    ...proposalDraftFormValues(type, payload),
    spaceId: 1,
    creatorId: 1,
    label: getProposalDraftType(type).label,
  };
  const parsed = schema.safeParse(candidate);
  if (parsed.success) return [];
  const seen = new Set<string>();
  const issues: ProposalDraftIssue[] = [];
  for (const issue of readableIssues(parsed.error.issues)) {
    const path = issue.path.map(safeSegment).join('.');
    const message = issueMessage(issue);
    const key = `${path}:${message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    issues.push({ path, message });
  }
  return issues;
}
