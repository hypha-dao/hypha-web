import {
  ALLOWED_IMAGE_FILE_SIZE,
  DEFAULT_IMAGE_ACCEPT,
  ECOSYSTEM_LOGO_IMAGE_ACCEPT,
  UPLOADTHING_STANDARD_MAX_SIZE_LABEL,
} from '../assets/constant';
import { isAddress } from 'viem';
import { z } from 'zod';
import {
  RETIRED_OVERVIEW_SECTION_KEYS,
  SPACE_NOUN_KINDS,
  SPACE_OVERVIEW_SECTION_KEYS,
  SPACE_SCREEN_LABEL_LOCALES,
  SPACE_SCREEN_LAYOUT_KEYS,
} from './screen-layout';
import { CATEGORIES, SPACE_FLAGS } from '../categories/types';
import {
  spaceLatitudeSchema,
  spaceLocationLabelSchema,
  spaceLocationSourceSchema,
  spaceLongitudeSchema,
} from '../geo/validation';
import { fitBrandTheme } from './theme';

const RETIRED_OVERVIEW_KEY_SET = new Set<string>(RETIRED_OVERVIEW_SECTION_KEYS);

function withoutRetiredOverviewKeys(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.filter(
    (key) => !(typeof key === 'string' && RETIRED_OVERVIEW_KEY_SET.has(key)),
  );
}

function withoutRetiredOverviewLabels(value: unknown): unknown {
  if (value == null || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }
  const next: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (RETIRED_OVERVIEW_KEY_SET.has(key)) continue;
    next[key] = entry;
  }
  return next;
}

const overviewSectionKeysField = z.preprocess(
  withoutRetiredOverviewKeys,
  z
    .array(z.enum(SPACE_OVERVIEW_SECTION_KEYS))
    .max(SPACE_OVERVIEW_SECTION_KEYS.length)
    .optional(),
);

/** Shared Hypha space slug rule (forms, APIs, MCP tools). */
export const spaceSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(50)
  .regex(
    /^[a-z0-9'-]+$/,
    'Slug must contain only lowercase letters, numbers, hyphens, and apostrophes',
  );

/** Query params for `GET /api/v1/spaces/[spaceSlug]/members` pagination. */
export const spaceMembersHttpPaginationQuerySchema = z
  .object({
    page: z.union([z.string(), z.number()]).optional(),
    pageSize: z.union([z.string(), z.number()]).optional(),
  })
  .transform((v) => {
    const rawPage =
      v.page !== undefined && v.page !== ''
        ? Number.parseInt(String(v.page), 10)
        : 1;
    const rawSize =
      v.pageSize !== undefined && v.pageSize !== ''
        ? Number.parseInt(String(v.pageSize), 10)
        : 10;
    return {
      page: Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1,
      pageSize: Number.isInteger(rawSize) && rawSize > 0 ? rawSize : 10,
    };
  });

/** `!opaque:server` where server may include extra colons (ports, IPv6 literals). */
const matrixRoomIdSchema = z
  .string()
  .trim()
  .regex(/^![^:]+:.+$/, 'Invalid Matrix room id format');

const SVG_FALLBACK_MIME_TYPES = new Set([
  '',
  'application/octet-stream',
  'binary/octet-stream',
]);

const isAcceptedSvgFallbackFile = (file: File) => {
  const isSvgByName = /\.svg$/i.test(file.name);
  return isSvgByName && SVG_FALLBACK_MIME_TYPES.has(file.type);
};

const isAcceptedSpaceLogoFile = (file: File) => {
  if (ECOSYSTEM_LOGO_IMAGE_ACCEPT.includes(file.type)) {
    return true;
  }

  return isAcceptedSvgFallbackFile(file);
};

const isAcceptedEcosystemLogoFile = (file: File) => {
  const acceptedMimeTypes =
    ECOSYSTEM_LOGO_IMAGE_ACCEPT.length > 0
      ? ECOSYSTEM_LOGO_IMAGE_ACCEPT
      : DEFAULT_IMAGE_ACCEPT;

  if (acceptedMimeTypes.includes(file.type)) {
    return true;
  }

  return isAcceptedSvgFallbackFile(file);
};

const createSpaceWeb2Props = {
  title: z
    .string()
    .trim()
    .min(1, 'Please enter your space name')
    .max(50, 'Title must contain at most 50 characters'),
  description: z
    .string()
    .trim()
    .min(1, 'Please add the purpose of your space')
    .max(300, 'Description must contain at most 300 characters'),
  slug: spaceSlugSchema.optional(),
  ecosystemLogoUrlLight: z.string().url().optional(),
  ecosystemLogoUrlDark: z.string().url().optional(),
  web3SpaceId: z.number().optional(),
  parentId: z.number().nullable(),
  categories: z.array(z.enum(CATEGORIES)).default([]),
  links: z
    .array(
      z.string().url('Please enter a valid URL (e.g., https://example.com)'),
    )
    .max(3)
    .default([]),
  address: z.string().optional(),
  flags: z.array(z.enum(SPACE_FLAGS)).default([]),
  pipelineEnabled: z.boolean().optional(),
  taskBoardEnabled: z.boolean().optional(),
  screenLayout: z
    .object({
      order: z
        .array(z.enum(SPACE_SCREEN_LAYOUT_KEYS))
        .max(SPACE_SCREEN_LAYOUT_KEYS.length)
        .optional(),
      hidden: z
        .array(z.enum(SPACE_SCREEN_LAYOUT_KEYS))
        .max(SPACE_SCREEN_LAYOUT_KEYS.length)
        .optional(),
      hiddenMobile: z
        .array(z.enum(SPACE_SCREEN_LAYOUT_KEYS))
        .max(SPACE_SCREEN_LAYOUT_KEYS.length)
        .optional(),
      showBanner: z.boolean().optional(),
      showBannerMobile: z.boolean().optional(),
      overview: z
        .object({
          order: overviewSectionKeysField,
          hidden: overviewSectionKeysField,
          rail: overviewSectionKeysField,
          hiddenMobile: overviewSectionKeysField,
          labels: z.preprocess(
            withoutRetiredOverviewLabels,
            z
              .record(
                z.enum(SPACE_OVERVIEW_SECTION_KEYS),
                z.record(
                  z.enum(SPACE_SCREEN_LABEL_LOCALES),
                  z.string().trim().min(1).max(48),
                ),
              )
              .optional(),
          ),
        })
        .optional(),
      labels: z
        .record(
          z.enum(SPACE_SCREEN_LAYOUT_KEYS),
          z.record(
            z.enum(SPACE_SCREEN_LABEL_LOCALES),
            z.string().trim().min(1).max(48),
          ),
        )
        .optional(),
      noun: z
        .object({
          kind: z.enum(SPACE_NOUN_KINDS).optional(),
          custom: z
            .record(
              z.enum(SPACE_SCREEN_LABEL_LOCALES),
              z.string().trim().min(1).max(48),
            )
            .optional(),
        })
        .optional(),
    })
    .optional(),
  latitude: spaceLatitudeSchema.nullable().optional(),
  longitude: spaceLongitudeSchema.nullable().optional(),
  locationLabel: spaceLocationLabelSchema.nullable().optional(),
  locationSource: spaceLocationSourceSchema.nullable().optional(),
  exchangeCapitals: z
    .object({
      seeks: z.array(z.string()).max(11),
      offers: z.array(z.string()).max(11),
    })
    .optional(),
};

export function refineSpaceLocationCoords(
  value: {
    latitude?: number | null;
    longitude?: number | null;
  },
  ctx: z.RefinementCtx,
): void {
  const hasLat = value.latitude != null;
  const hasLng = value.longitude != null;
  if (hasLat !== hasLng) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Latitude and longitude must both be set or both be cleared',
      path: hasLat ? ['longitude'] : ['latitude'],
    });
  }
  if (hasLat && hasLng && value.latitude === 0 && value.longitude === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Coordinates at 0,0 are not allowed',
      path: ['latitude'],
    });
  }
}

export const schemaCreateSpaceWeb2 = z
  .object(createSpaceWeb2Props)
  .superRefine(refineSpaceLocationCoords);

/** The on-chain id and the wallet address a new Space is created with: both required. */
export const schemaCreateSpaceIdentity = z.object({
  web3SpaceId: z.number().int().positive(),
  address: z.string().refine((value) => isAddress(value, { strict: false }), {
    message: 'Invalid Ethereum address',
  }),
});

/** What the create action and the create route accept. */
export const schemaCreateSpaceInput = z.intersection(
  schemaCreateSpaceWeb2,
  z.intersection(
    schemaCreateSpaceIdentity,
    z.object({
      logoUrl: z.string().url().optional(),
      leadImage: z.string().url().optional(),
      ecosystemLogoUrlLight: z.string().url().optional(),
      ecosystemLogoUrlDark: z.string().url().optional(),
    }),
  ),
);

export const createSpaceWeb2FileUrls = {
  logoUrl: z.string().url('A space icon is required'),
  leadImage: z.string().url('A space banner is required'),
};

export const schemaCreateSpaceWeb2FileUrls = z.object(createSpaceWeb2FileUrls);

const createSpaceWeb3Props = {
  quorum: z.number().min(1).max(100).optional(),
  unity: z.number().min(1).max(100).optional(),
  votingPowerSource: z.number().min(0).max(100).optional(),
  joinMethod: z.number().min(0).max(100).optional(),
  exitMethod: z.number().min(0).max(100).optional(),
  access: z.number().int().min(0).max(3).optional(),
  discoverability: z.number().int().min(0).max(3).optional(),
};
export const schemaCreateSpaceWeb3 = z.object(createSpaceWeb3Props);

export const createSpaceFiles = {
  logoUrl: z.union([
    z.string().url('A space icon is required'),
    z
      .instanceof(File)
      .refine(
        (file) => file.size <= ALLOWED_IMAGE_FILE_SIZE,
        `File size must be less than ${UPLOADTHING_STANDARD_MAX_SIZE_LABEL}`,
      )
      .refine(
        (file) => isAcceptedSpaceLogoFile(file),
        'File must be an image (JPEG, PNG, GIF, WEBP, or SVG)',
      ),
  ]),
  leadImage: z.union([
    z.string().url('A space banner is required'),
    z
      .instanceof(File)
      .refine(
        (file) => file.size <= ALLOWED_IMAGE_FILE_SIZE,
        `File size must be less than ${UPLOADTHING_STANDARD_MAX_SIZE_LABEL}`,
      )
      .refine(
        (file) => DEFAULT_IMAGE_ACCEPT.includes(file.type),
        'File must be an image (JPEG, PNG, GIF, WEBP)',
      ),
  ]),
  ecosystemLogoUrlLight: z
    .union([
      z.string().url('A light ecosystem logo must be a valid URL'),
      z
        .instanceof(File)
        .refine(
          (file) => file.size <= ALLOWED_IMAGE_FILE_SIZE,
          `File size must be less than ${UPLOADTHING_STANDARD_MAX_SIZE_LABEL}`,
        )
        .refine(
          (file) => isAcceptedEcosystemLogoFile(file),
          'File must be an image (JPEG, PNG, GIF, WEBP, or SVG)',
        ),
    ])
    .optional(),
  ecosystemLogoUrlDark: z
    .union([
      z.string().url('A dark ecosystem logo must be a valid URL'),
      z
        .instanceof(File)
        .refine(
          (file) => file.size <= ALLOWED_IMAGE_FILE_SIZE,
          `File size must be less than ${UPLOADTHING_STANDARD_MAX_SIZE_LABEL}`,
        )
        .refine(
          (file) => isAcceptedEcosystemLogoFile(file),
          'File must be an image (JPEG, PNG, GIF, WEBP, or SVG)',
        ),
    ])
    .optional(),
};

export const schemaCreateSpaceFiles = z.object(createSpaceFiles);
// The on-chain id and the wallet address are set at creation and never updated.
const updatableSpaceWeb2Props = z
  .object(createSpaceWeb2Props)
  .omit({ web3SpaceId: true, address: true }).shape;

export const updateSpaceProps = {
  ...updatableSpaceWeb2Props,
  logoUrl: z
    .string()
    .url('A space icon must be a valid URL')
    .nullable()
    .optional(),
  leadImage: z
    .string()
    .url('A space banner must be a valid URL')
    .nullable()
    .optional(),
  ecosystemLogoUrlLight: z
    .string()
    .url('A light ecosystem logo must be a valid URL')
    .nullable()
    .optional(),
  ecosystemLogoUrlDark: z
    .string()
    .url('A dark ecosystem logo must be a valid URL')
    .nullable()
    .optional(),
  title: createSpaceWeb2Props.title.optional(),
  description: createSpaceWeb2Props.description.optional(),
  // PATCH semantics: omit = leave unchanged; null = clear parent.
  parentId: createSpaceWeb2Props.parentId.optional(),
  categories: createSpaceWeb2Props.categories.optional(),
  links: createSpaceWeb2Props.links.optional(),
  flags: createSpaceWeb2Props.flags.optional(),
  pipelineEnabled: z.boolean().optional(),
  taskBoardEnabled: z.boolean().optional(),
  chatRoomId: matrixRoomIdSchema.nullable().optional(),
  theme: z
    .object({
      template: z.enum(['hypha', 'energy', 'brand']),
      accent: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      accentDeep: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      paper: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      ink: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      button: z.enum(['square', 'soft', 'pill']),
      fontHeading: z.string().max(40).optional(),
      fontBody: z.string().max(40).optional(),
      card: z.enum(['square', 'soft']).optional(),
      labelCase: z.enum(['upper', 'sentence']).optional(),
      paperDark: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      inkDark: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      accentEnd: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      selection: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      selectionDark: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      panel: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      panelDark: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      line: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      lineDark: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      muted: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      mutedDark: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      input: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      inputDark: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      raised: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      raisedDark: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      toggle: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      toggleDark: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/)
        .optional(),
      note: z.string().max(200).optional(),
    })
    .superRefine((theme, ctx) => {
      if (theme.template === 'hypha') return;
      for (const key of ['accent', 'accentDeep', 'paper', 'ink'] as const) {
        if (!theme[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: 'Energy and brand themes need all four colours',
          });
        }
      }
    })
    .transform((theme) => {
      if (theme.template !== 'brand') return theme;
      return fitBrandTheme(theme);
    })
    .nullable()
    .optional(),
};

export const schemaUpdateSpace = z
  .object(updateSpaceProps)
  .superRefine(refineSpaceLocationCoords);

// The update by slug links a chat room to a space. The slug only selects the
// row: it is matched as stored, not checked against the rule for new slugs, so
// spaces with an older slug format stay updatable.
export const schemaUpdateSpaceBySlug = z.object({
  slug: z.string().trim().min(1),
  chatRoomId: updateSpaceProps.chatRoomId,
});

export const schemaCreateSpaceFields = z.object({
  ...createSpaceWeb2Props,
  ...createSpaceWeb3Props,
});

export const schemaCreateSpace = schemaCreateSpaceFields.superRefine(
  refineSpaceLocationCoords,
);
