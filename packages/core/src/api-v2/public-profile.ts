import { cleanProfileText } from '../people/profile-text';
import { SPACE_ACTOR_SUB_PREFIX } from '../people/server/space-actor-person';

/**
 * Privacy rule for every `/api/v2` response (binding, present and future):
 * a v2 response never contains sensitive personal data (`email`, banking/KYC
 * data, `preferredCurrency`, or any other private `people` column). A person is
 * built by `toPublicPerson` and nowhere else, from an explicit ALLOWLIST
 * (default deny: a new column is not exposed until someone adds it here), never
 * from a DB row or by spreading one. The wallet address is not part of a person:
 * only a person reading their own data (`/v2/people/me?include=address`) gets it.
 */

/** The fields of a person in every v2 answer: always all of them. */
export const PUBLIC_PERSON_FIELDS = [
  'sub',
  'displayName',
  'name',
  'surname',
  'nickname',
  'slug',
  'avatarUrl',
] as const;

/**
 * A person as every v2 answer shows them (#2787). `sub` is the reference to a person: an
 * identifier, the same on every channel, and never proof of who is calling. The rest is the public
 * profile from the central record; a field the person has not filled in is `null`.
 */
export type PublicPerson = {
  sub: string;
  /** Calculated, never stored: name and surname (or the one there is), nickname, then handle. */
  displayName: string | null;
  name: string | null;
  surname: string | null;
  nickname: string | null;
  /** The handle: the last part of the person's profile link. It can change. */
  slug: string | null;
  avatarUrl: string | null;
};

/** What a person is built from: the stored public profile fields. */
export type PublicProfileSource = {
  sub?: string | null;
  slug?: string | null;
  name?: string | null;
  surname?: string | null;
  nickname?: string | null;
  avatarUrl?: string | null;
};

const textOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null;

/**
 * The one function that builds a person for a v2 answer (a test keeps it so). `null` when there is
 * nobody to show: no profile, no `sub`, or the row of a Space that acts as a person. People write
 * the text fields themselves: one that holds an email, a wallet address or an account id is `null`.
 */
export function toPublicPerson(
  profile: PublicProfileSource | null | undefined,
): PublicPerson | null {
  const sub = textOrNull(profile?.sub);
  if (!profile || !sub || sub.startsWith(SPACE_ACTOR_SUB_PREFIX)) return null;
  const name = cleanProfileText(profile.name);
  const surname = cleanProfileText(profile.surname);
  const nickname = cleanProfileText(profile.nickname);
  const slug = cleanProfileText(profile.slug);
  const fullName = [name, surname].filter(Boolean).join(' ');
  return {
    sub,
    displayName: fullName || nickname || slug,
    name,
    surname,
    nickname,
    slug,
    avatarUrl: textOrNull(profile.avatarUrl),
  };
}

/** A Space shown as an author: its title as `name`, never its address. */
export type PublicSpaceAuthor = {
  name: string;
  surname: string;
  type: 'space';
};

/** The author of a proposal or an agreement: a person, or a Space. */
export type PublicAuthor =
  | (PublicPerson & { type: 'person' })
  | PublicSpaceAuthor;

/**
 * The author of a document. `creator` says what the document's row resolved to; a person's fields
 * come from `profile`, never from `creator`. `null` when no one can be shown.
 */
export function toPublicAuthor(
  creator: { type?: 'person' | 'space'; name?: string } | null | undefined,
  profile: PublicProfileSource | null | undefined,
): PublicAuthor | null {
  if (creator?.type === 'space')
    return { name: creator.name ?? '', surname: '', type: 'space' };
  if (creator?.type !== 'person') return null;
  const person = toPublicPerson(profile);
  return person && { ...person, type: 'person' };
}

/** The fields a space never carries in v2, in a list or alone (`SpaceFacts`). */
const SPACE_OMISSIONS = [
  'memberAddresses',
  'members',
  'memberPersonIds',
  'documents',
  'creatorAddress',
  'chatRoomId',
  'isArchived',
  'signalWorkflow',
  'pipelineConfig',
] as const;

/**
 * The only fields v2 intentionally omits from a v1 item, by route. The
 * v1 ⊆ v2 contract tests exempt exactly these, by name (K12 amendment:
 * superset except explicitly listed omissions). A space is one model in a list
 * and alone (K163 D2): the same omissions in both.
 */
export const V2_EXPLICIT_OMISSIONS = {
  spacesListItem: SPACE_OMISSIONS,
  spaceDetail: SPACE_OMISSIONS,
  documentCreator: ['address'],
} as const;

/**
 * Keys that must never appear anywhere in a v2 response (contract test). `sub` is not here: a
 * complete person object carries it, and `isPublicPersonShape` keeps it out of everything else.
 */
export const V2_RESPONSE_DENYLIST = [
  'email',
  'preferredCurrency',
  'memberAddresses',
  'creatorAddress',
  'chatRoomId',
  'memberPersonIds',
] as const;

/** Whether an object has every field of a person: the only kind that may carry a `sub`. */
export const isPublicPersonShape = (value: object): boolean =>
  PUBLIC_PERSON_FIELDS.every((field) => field in value);
