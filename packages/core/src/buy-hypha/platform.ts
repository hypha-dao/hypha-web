/**
 * The Hypha platform org already has the Bridge customer Fund a Space uses.
 * Platform first, then the Hypha space. No new customer is created.
 */
export const HYPHA_PLATFORM_SLUGS = ['hypha-platform', 'hypha'] as const;

export type HyphaPlatformSlug = (typeof HYPHA_PLATFORM_SLUGS)[number];
