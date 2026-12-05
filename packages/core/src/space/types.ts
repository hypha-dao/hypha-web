import { Category, SpaceFlags } from '@hypha-platform/core/client';
import type { SpaceLocationSource } from '../geo/validation';
import { Document } from '@hypha-platform/core/client';
import { Person } from '@hypha-platform/core/client';

export interface Space {
  id: number;
  logoUrl?: string | null;
  ecosystemLogoUrlLight?: string | null;
  ecosystemLogoUrlDark?: string | null;
  leadImage?: string | null;
  title: string;
  description: string | null;
  slug: string;
  parentId?: number | null;
  web3SpaceId?: number | null;
  links: string[];
  categories: Category[];
  subspaces?: Space[];
  members?: Person[];
  memberCount?: number;
  /**
   * Database membership person ids. The network directory uses these for the
   * member census so the page does not wait on every on-chain member list.
   */
  memberPersonIds?: number[];
  /** True when on-chain enrichment failed for this space (distinct from zero counts). */
  onChainDataMissing?: boolean;
  memberAddresses?: `0x${string}`[];
  documentCount?: number;
  documents?: Document[];
  address?: string | null;
  /**
   * On-chain deployer from space details. Not a database column — attached
   * when spaces are loaded for the network map, then dropped from the pin.
   */
  creatorAddress?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  locationLabel?: string | null;
  locationSource?: SpaceLocationSource | null;
  locatedAt?: Date | null;
  /** Matrix room id for space chat when provisioned. */
  chatRoomId?: string | null;
  /** When true, Pipeline is available for this space. */
  pipelineEnabled?: boolean;
  /**
   * Naming choice from space settings. Missing means the Space preset.
   * `other` keeps the typed word in `custom` by locale.
   */
  screenLayout?: {
    noun?: {
      kind?: string | null;
      custom?: Record<string, string> | null;
    } | null;
  } | null;
  flags: SpaceFlags[];
  parent?: Space | null;
  organisationSpaces?: Space[];
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateSpaceInput {
  title: string;
  description: string;
  logoUrl?: string;
  ecosystemLogoUrlLight?: string;
  ecosystemLogoUrlDark?: string;
  leadImage?: string;
  slug?: string;
  parentId?: number | null;
  links?: string[];
  categories?: Category[];
  flags?: SpaceFlags[];
  latitude?: number | null;
  longitude?: number | null;
  locationLabel?: string | null;
  locationSource?: SpaceLocationSource | null;
  /** Forms of capital this space seeks and offers. Omitted leaves them unchanged. */
  exchangeCapitals?: {
    seeks: string[];
    offers: string[];
  };
}

export interface UpdateSpaceInput {
  title?: string;
  description?: string;
  logoUrl?: string | null;
  ecosystemLogoUrlLight?: string | null;
  ecosystemLogoUrlDark?: string | null;
  leadImage?: string | null;
  slug?: string;
  parentId?: number | null;
  web3SpaceId?: number;
  address?: string;
  latitude?: number | null;
  longitude?: number | null;
  locationLabel?: string | null;
  locationSource?: SpaceLocationSource | null;
  chatRoomId?: string | null;
  flags?: SpaceFlags[];
  pipelineEnabled?: boolean;
  /** Forms of capital this space seeks and offers. Omitted leaves them unchanged. */
  exchangeCapitals?: {
    seeks: string[];
    offers: string[];
  };
}

export type UpdateSpaceBySlugInput = { slug: string } & UpdateSpaceInput;

export type UpdateSpaceByIdInput = { id: number } & UpdateSpaceInput;

export interface SpaceListOptions {
  page?: number;
  pageSize?: number;
  sort?: {
    field: keyof Space;
    direction: 'asc' | 'desc';
  };
}

export type DeleteSpaceBySlugInput = { slug: string };
