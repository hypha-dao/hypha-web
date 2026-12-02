export interface Person {
  id: number;
  name?: string;
  surname?: string;
  email?: string;
  slug?: string;
  /**
   * The account id (Privy user id). NEVER set on a `Person` built by `mapToDomainPerson`: it is
   * kept off the domain model on purpose (#790). Only the web auth gates put the verified id back
   * (`withVerifiedSub`, for ownership checks); a caller built any other way, such as the MCP's,
   * has `person.sub` undefined. Code that needs the account id must read it in the data layer by
   * `person.id` (a join on `people.sub`), as `findPersonMatrixLinks` does. Passing `person.sub`
   * somewhere compiles and silently never matches (the cause of #2610 batch 3b).
   */
  sub?: string;
  avatarUrl?: string;
  leadImageUrl?: string;
  description?: string;
  location?: string;
  nickname?: string;
  address?: string;
  /** ISO 4217 code balances are shown in. Undefined means USD. */
  preferredCurrency?: string;
  /** How this person primarily shows up. Unset until they choose. */
  primaryOrientation?: 'member' | 'builder' | 'investor' | null;
  /**
   * The one line they wrote after choosing how they show up.
   * Undefined when the column is not on this database yet.
   */
  networkOffer?: string | null;
  links?: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface GetPersonByIdInput {
  id?: number;
}

export interface GetPersonBySubInput {
  sub?: string;
}

export interface GetPeopleBySubsInput {
  subs?: string[];
}
