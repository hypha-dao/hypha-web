import type { OriginView } from '../origin';
import type {
  CoreContributorCompensationPeriod,
  CoreContributorDurationUnit,
  CoreContributorFrequency,
  CoreContributorStatus,
} from './constants';

export type CoreContributorPayout = {
  amount: string;
  token: string;
};

export type CoreContributorPerson = {
  id: number;
  slug: string;
  name: string;
  surname: string;
  nickname: string | null;
  avatarUrl: string | null;
  address: string | null;
};

export type CoreContributorRecord = {
  id: number;
  spaceId: number;
  spaceSlug: string;
  documentId: number;
  documentSlug: string | null;
  person: CoreContributorPerson;
  roleTitle: string;
  durationValue: number;
  durationUnit: CoreContributorDurationUnit;
  /**
   * Share of full time the role takes, a whole percent from 1 to 100. Null or
   * absent on roles saved before the field existed: show nothing for those.
   */
  timeCommitmentPercent?: number | null;
  frequency: CoreContributorFrequency;
  /** Optional: null when the role states no compensation period. */
  compensationPeriod: CoreContributorCompensationPeriod | null;
  /** Expected compensation. Optional: empty when the role states none. */
  payouts: CoreContributorPayout[];
  responsibilities: string[];
  status: CoreContributorStatus;
  startsAt: string | null;
  endsAt: string | null;
  creatorPersonId: number | null;
  createdAt: string;
  updatedAt: string;
  origin: OriginView;
};

export type SpaceCoreContributorsOverview = {
  spaceSlug: string;
  contributors: CoreContributorRecord[];
  /**
   * When each person last posted an activity update in this space (ISO time),
   * keyed by person id. A person with no update has no entry. Only the web
   * overview endpoint fills it, so a missing map reads as no activity.
   */
  latestUpdateAtByPersonId?: Record<number, string>;
};

export type CoreContributorUpdateLink = {
  label: string;
  url: string;
};

export type CoreContributorUpdateRecord = {
  id: number;
  spaceId: number;
  personId: number;
  authorPersonId: number | null;
  authorName: string;
  authorAvatarUrl: string | null;
  text: string;
  links: CoreContributorUpdateLink[];
  createdAt: string;
  origin: OriginView;
};

export function coreContributorDisplayName(
  person: Pick<CoreContributorPerson, 'name' | 'surname' | 'nickname' | 'slug'>,
): string {
  const full = [person.name, person.surname].filter(Boolean).join(' ').trim();
  return full || person.nickname?.trim() || person.slug;
}

export type CoreContributorPersonCard = {
  person: CoreContributorPerson;
  roles: CoreContributorRecord[];
};

export function groupActiveCoreContributorsByPerson(
  contributors: readonly CoreContributorRecord[],
): CoreContributorPersonCard[] {
  const byPerson = new Map<number, CoreContributorPersonCard>();
  for (const role of contributors) {
    if (role.status !== 'active') continue;
    const existing = byPerson.get(role.person.id);
    if (existing) {
      existing.roles.push(role);
    } else {
      byPerson.set(role.person.id, { person: role.person, roles: [role] });
    }
  }
  return [...byPerson.values()];
}
