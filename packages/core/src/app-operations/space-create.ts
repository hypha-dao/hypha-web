import { z } from 'zod';
import slugify from 'slugify';
import { encodeFunctionData } from 'viem';
import { spaceSlugSchema } from '../space/validation';
import {
  daoSpaceFactoryImplementationAbi,
  daoSpaceFactoryImplementationAddress,
} from '../generated';
import type { ChainCall } from './signing';

/** Spaces are created by the factory on Base mainnet (the only chain it is deployed on). */
export const SPACE_FACTORY_CHAIN_ID = 8453;
export const SPACE_FACTORY_ADDRESS =
  daoSpaceFactoryImplementationAddress[SPACE_FACTORY_CHAIN_ID];

/**
 * The input of a `space.create` operation (#3010, #2784): the first slice is a top-level Space
 * with a title, a description, an optional slug and the on-chain settings the Hypha app's own
 * create form sets. No images, no parent, no links or categories yet.
 *
 * The settings the create form fixes are fixed here too, with the same values, so a Space created
 * through an app is governed like one created in Hypha: unity 80, quorum 50, voting power source 2,
 * exit method 1. The ones the form lets a person choose are input, with the form's defaults.
 */
export const SPACE_CREATE_FIXED_SETTINGS = {
  unity: 80,
  quorum: 50,
  votingPowerSource: 2,
  exitMethod: 1,
} as const;

const setting = z.number().int().min(0).max(3);

export const spaceCreateInputSchema = z
  .object({
    title: z.string().trim().min(1).max(50),
    description: z.string().trim().min(1).max(300),
    slug: spaceSlugSchema.optional(),
    /** A test Space: hidden from lists that leave sandboxes out, unlisted on chain by default. */
    sandbox: z.boolean().optional(),
    joinMethod: setting.optional(),
    access: setting.optional(),
    discoverability: setting.optional(),
  })
  .strict();

export type SpaceCreateInput = z.input<typeof spaceCreateInputSchema>;

/** The stored input: every field set, the slug decided. What the approval page shows and the call uses. */
export type SpaceCreateStoredInput = {
  title: string;
  description: string;
  slug: string;
  sandbox: boolean;
  unity: number;
  quorum: number;
  votingPowerSource: number;
  exitMethod: number;
  joinMethod: number;
  access: number;
  discoverability: number;
};

/** Which rule refused the input, without echoing it. */
export const SPACE_CREATE_FIELD_RULES: Record<string, string> = {
  title: 'The title must be 1 to 50 characters.',
  description: 'The description must be 1 to 300 characters.',
  slug: 'The slug must be 1 to 50 characters: lowercase letters, numbers, hyphens and apostrophes.',
  sandbox: 'sandbox must be true or false.',
  joinMethod: 'joinMethod must be a whole number from 0 to 3.',
  access: 'access must be a whole number from 0 to 3.',
  discoverability: 'discoverability must be a whole number from 0 to 3.',
};

export type SpaceCreateParse =
  | { ok: true; input: SpaceCreateStoredInput }
  | { ok: false; field: string; message: string };

/**
 * Validates the input and applies the create form's defaults: join method 2, access 2,
 * discoverability 3 for a sandbox and 0 otherwise. Without a slug, the slug is made from the title
 * as the Hypha app does; a title that gives no valid slug needs one.
 */
export function parseSpaceCreateInput(raw: unknown): SpaceCreateParse {
  const parsed = spaceCreateInputSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = String(issue?.path[0] ?? '');
    if (issue?.code === 'unrecognized_keys') {
      return {
        ok: false,
        field: 'input',
        message: `Unknown field: ${issue.keys.join(', ')}.`,
      };
    }
    return {
      ok: false,
      field: field || 'input',
      message: SPACE_CREATE_FIELD_RULES[field] ?? 'Invalid input.',
    };
  }
  const d = parsed.data;
  const slug = d.slug ?? slugify(d.title, { lower: true, strict: true });
  if (!spaceSlugSchema.safeParse(slug).success) {
    return {
      ok: false,
      field: 'slug',
      message: 'No slug can be made from this title: send a slug.',
    };
  }
  const sandbox = d.sandbox ?? false;
  return {
    ok: true,
    input: {
      title: d.title,
      description: d.description,
      slug,
      sandbox,
      ...SPACE_CREATE_FIXED_SETTINGS,
      joinMethod: d.joinMethod ?? 2,
      access: d.access ?? 2,
      discoverability: d.discoverability ?? (sandbox ? 3 : 0),
    },
  };
}

/** The on-chain settings of a stored input, in the factory's terms. */
export function spaceCreateChainSettings(input: SpaceCreateStoredInput) {
  return {
    unity: input.unity,
    quorum: input.quorum,
    votingPowerSource: input.votingPowerSource,
    exitMethod: input.exitMethod,
    joinMethod: input.joinMethod,
    access: input.access,
    discoverability: input.discoverability,
  };
}

/**
 * The call the person signs: the factory's `createSpace` with the stored settings, the same call
 * the Hypha app's create form sends. Built on the server from the stored input only.
 */
export function spaceCreateCall(input: SpaceCreateStoredInput): ChainCall {
  const settings = spaceCreateChainSettings(input);
  return {
    chainId: SPACE_FACTORY_CHAIN_ID,
    to: SPACE_FACTORY_ADDRESS,
    data: encodeFunctionData({
      abi: daoSpaceFactoryImplementationAbi,
      functionName: 'createSpace',
      args: [
        {
          unity: BigInt(settings.unity),
          quorum: BigInt(settings.quorum),
          votingPowerSource: BigInt(settings.votingPowerSource),
          exitMethod: BigInt(settings.exitMethod),
          joinMethod: BigInt(settings.joinMethod),
          access: BigInt(settings.access),
          discoverability: BigInt(settings.discoverability),
        },
      ],
    }),
    value: '0',
  };
}
