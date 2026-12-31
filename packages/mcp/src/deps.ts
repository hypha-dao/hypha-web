import type {
  Caller,
  Failure,
  ListSpacesData,
  ListSpacesInput,
  MyMembership,
  SpaceDetail,
  ListProposalsData,
  MyVote,
  ListProposalsInput,
  GetSpaceInput,
  ListSignalsData,
  ListSignalsInput,
  GetSignalInput,
  SignalDetail,
  GetQuestInput,
  QuestDetail,
  ListQuestsData,
  ListQuestsInput,
  CreateSignalInput,
  CreatedSignal,
  UpdateSignalInput,
  UpdatedSignal,
  VoteSignalsInput,
  VotedSignals,
  GetSignalDiscussionInput,
  SignalDiscussion,
  CommentSignalInput,
  CommentFailure,
  CommentedSignal,
  ListMembersInput,
  ListMembersData,
  ListChatsInput,
  ListChatsData,
  ListChatMessagesInput,
  ListChatMessagesData,
  CreateQuestDraftInput,
  CreatedQuestDraft,
  PostQuestUpdateInput,
  PostedQuestUpdate,
  ListQuestTasksInput,
  ListQuestTasksData,
  GetQuestTaskInput,
  QuestTaskDetail,
  ListQuestDraftsInput,
  ListQuestDraftsData,
  GetQuestDraftInput,
  QuestDraftDetail,
  UpdateQuestDraftInput,
  UpdatedQuestDraft,
  DeleteQuestDraftInput,
  DeletedQuestDraft,
  CreateQuestTaskInput,
  CreatedQuestTask,
  UpdateQuestTaskInput,
  UpdatedQuestTask,
  UpdateQuestInput,
  UpdatedQuest,
  DeleteQuestInput,
  DeletedQuest,
  ListCompassSectionsInput,
  ListCompassSectionsData,
  GetCompassSectionInput,
  CompassSectionDetail,
  GetCompassSectionDiscussionInput,
  CompassSectionDiscussion,
  CreateCompassSectionInput,
  CreatedCompassSection,
  UpdateCompassSectionInput,
  UpdatedCompassSection,
  DeleteCompassSectionInput,
  DeletedCompassSection,
  CommentCompassSectionInput,
  CommentedCompassSection,
  CompassCommentFailure,
  ListDealsInput,
  ListDealsData,
  GetDealInput,
  DealDetail,
  ListCoreContributorsInput,
  ListCoreContributorsData,
  ListCoreContributorUpdatesInput,
  ListCoreContributorUpdatesData,
  PostCoreContributorUpdateInput,
  PostedCoreContributorUpdate,
  GetPipelineConfigInput,
  PipelineConfigDetail,
  WriteDealInput,
  CreatedDeal,
  PatchDealInput,
  UpdatedDeal,
  DeleteDealInput,
  DeletedDeal,
  ListProposalDraftTypesInput,
  ListProposalDraftTypesData,
  ListProposalDraftsInput,
  ListProposalDraftsData,
  GetProposalDraftInput,
  ProposalDraftDetail,
  CreateProposalDraftInput,
  CreatedProposalDraft,
  UpdateProposalDraftInput,
  UpdatedProposalDraft,
  DeleteProposalDraftInput,
  DeletedProposalDraft,
  ProposalDraftFailure,
} from '@hypha-platform/core/server';

/**
 * Everything the MCP package needs from the outside, injected per request. The package never
 * imports the database or the authorization-server package: it calls the feature functions it
 * is handed (bound to a database and a caller by the route glue) and nothing else.
 */
export type UserCaller = Extract<Caller, { kind: 'user' }>;

/**
 * A request the edge let through the token check but that cannot act: shown to the model as a tool
 * error with the edge's plain wording (what the person can do). The channel codes come from the
 * per-request channel check (#2781 PR 4): user-facing words say "app" and "substrate" (K153).
 */
export type Refusal = {
  code:
    | 'no_profile'
    | 'rate_limited'
    | 'person_required'
    | 'channel_inactive'
    | 'grant_missing'
    | 'grant_inactive'
    | 'scope_not_allowed'
    | 'source_unavailable';
  message: string;
  retryAfterSeconds?: number;
};

export type McpAccess =
  /** `channel`: where the caller's local person id means something; for the write log line. */
  | { kind: 'caller'; caller: UserCaller; channel?: { id: string } }
  | {
      kind: 'refused';
      refusal: Refusal;
      /** Who was refused, when known, for the write log line (ids only). */
      audit?: { channelId?: string; personId?: number };
    };

export type McpFeatures = {
  listSpaces(
    input: ListSpacesInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ListSpacesData } | Failure>;
  getSpace(
    input: GetSpaceInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: SpaceDetail } | Failure>;
  listProposals(
    input: ListProposalsInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ListProposalsData } | Failure>;
  getMyVote(
    input: { spaceSlug: string; documentSlug: string },
    caller: UserCaller,
  ): Promise<{ ok: true; data: MyVote } | Failure>;
  listSignals(
    input: ListSignalsInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ListSignalsData } | Failure>;
  getSignal(
    input: GetSignalInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: SignalDetail } | Failure>;
  getSignalDiscussion(
    input: GetSignalDiscussionInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: SignalDiscussion } | Failure>;
  listQuests(
    input: ListQuestsInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ListQuestsData } | Failure>;
  getQuest(
    input: GetQuestInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: QuestDetail } | Failure>;
  listQuestTasks(
    input: ListQuestTasksInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ListQuestTasksData } | Failure>;
  getQuestTask(
    input: GetQuestTaskInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: QuestTaskDetail } | Failure>;
  listQuestDrafts(
    input: ListQuestDraftsInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ListQuestDraftsData } | Failure>;
  getQuestDraft(
    input: GetQuestDraftInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: QuestDraftDetail } | Failure>;
  getMyMembership(
    input: { spaceSlug: string },
    caller: UserCaller,
  ): Promise<{ ok: true; data: MyMembership } | Failure>;
  listMembers(
    input: ListMembersInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ListMembersData } | Failure>;
  listChats(
    input: ListChatsInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ListChatsData } | Failure>;
  listChatMessages(
    input: ListChatMessagesInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ListChatMessagesData } | Failure>;
  /** Proposal types and the caller's own proposal drafts. */
  listProposalDraftTypes(
    input: ListProposalDraftTypesInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ListProposalDraftTypesData } | Failure>;
  listProposalDrafts(
    input: ListProposalDraftsInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ListProposalDraftsData } | Failure>;
  getProposalDraft(
    input: GetProposalDraftInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ProposalDraftDetail } | Failure>;
  /**
   * The proposal draft writes; only reached while `writesEnabled` is true. They write a draft
   * and nothing else: there is no feature here that submits a proposal.
   */
  createProposalDraft(
    input: CreateProposalDraftInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: CreatedProposalDraft } | ProposalDraftFailure>;
  updateProposalDraft(
    input: UpdateProposalDraftInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: UpdatedProposalDraft } | ProposalDraftFailure>;
  deleteProposalDraft(
    input: DeleteProposalDraftInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: DeletedProposalDraft } | Failure>;
  /** The writes (#2744, #2775); only reached while `writesEnabled` is true. */
  createSignal(
    input: CreateSignalInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: CreatedSignal } | Failure>;
  updateSignal(
    input: UpdateSignalInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: UpdatedSignal } | Failure>;
  voteSignals(
    input: VoteSignalsInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: VotedSignals } | Failure>;
  commentSignal(
    input: CommentSignalInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: CommentedSignal } | CommentFailure>;
  /** The quest writes (#2610 batch 4b); only reached while `writesEnabled` is true. */
  createQuestDraft(
    input: CreateQuestDraftInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: CreatedQuestDraft } | Failure>;
  updateQuestDraft(
    input: UpdateQuestDraftInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: UpdatedQuestDraft } | Failure>;
  deleteQuestDraft(
    input: DeleteQuestDraftInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: DeletedQuestDraft } | Failure>;
  postQuestUpdate(
    input: PostQuestUpdateInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: PostedQuestUpdate } | Failure>;
  createQuestTask(
    input: CreateQuestTaskInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: CreatedQuestTask } | Failure>;
  updateQuestTask(
    input: UpdateQuestTaskInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: UpdatedQuestTask } | Failure>;
  updateQuest(
    input: UpdateQuestInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: UpdatedQuest } | Failure>;
  deleteQuest(
    input: DeleteQuestInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: DeletedQuest } | Failure>;
  listCompassSections(
    input: ListCompassSectionsInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ListCompassSectionsData } | Failure>;
  getCompassSection(
    input: GetCompassSectionInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: CompassSectionDetail } | Failure>;
  getCompassSectionDiscussion(
    input: GetCompassSectionDiscussionInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: CompassSectionDiscussion } | Failure>;
  createCompassSection(
    input: CreateCompassSectionInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: CreatedCompassSection } | Failure>;
  updateCompassSection(
    input: UpdateCompassSectionInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: UpdatedCompassSection } | Failure>;
  deleteCompassSection(
    input: DeleteCompassSectionInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: DeletedCompassSection } | Failure>;
  commentCompassSection(
    input: CommentCompassSectionInput,
    caller: UserCaller,
  ): Promise<
    { ok: true; data: CommentedCompassSection } | CompassCommentFailure
  >;
  listDeals(
    input: ListDealsInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ListDealsData } | Failure>;
  getDeal(
    input: GetDealInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: DealDetail } | Failure>;
  getPipelineConfig(
    input: GetPipelineConfigInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: PipelineConfigDetail } | Failure>;
  createDeal(
    input: WriteDealInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: CreatedDeal } | Failure>;
  updateDeal(
    input: PatchDealInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: UpdatedDeal } | Failure>;
  deleteDeal(
    input: DeleteDealInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: DeletedDeal } | Failure>;
  listCoreContributors(
    input: ListCoreContributorsInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ListCoreContributorsData } | Failure>;
  listCoreContributorUpdates(
    input: ListCoreContributorUpdatesInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: ListCoreContributorUpdatesData } | Failure>;
  postCoreContributorUpdate(
    input: PostCoreContributorUpdateInput,
    caller: UserCaller,
  ): Promise<{ ok: true; data: PostedCoreContributorUpdate } | Failure>;
};

/** The allow-listed fields of the one log line per tool call (see `log.ts`). */
export type ToolCallLog = {
  tool: string;
  outcome: string;
  durationMs: number;
  clientId?: string | null;
  itemCount?: number;
  /** Set on a write tool: the line becomes the audit line `mcp.write`. Ids only. */
  write?: {
    /** Absent when the caller could not be resolved. */
    channelId?: string;
    /** The person's id in that channel's database; means nothing without `channelId`. */
    personId?: number;
    spaceId?: number;
    signalId?: number;
    questId?: number;
    taskId?: number;
    draftId?: number;
    sectionId?: number;
    dealId?: number;
    duplicate?: boolean;
    action?:
      | 'create'
      | 'update'
      | 'vote'
      | 'comment'
      | 'draft'
      | 'post'
      | 'delete';
    vote?: 'up' | 'down' | 'remove';
    fields?: string[];
    changed?: boolean;
    /** True when the write started the signal's discussion (created its room). */
    discussionStarted?: boolean;
    /** People tagged, and people that could not be (counts only). */
    mentioned?: number;
    notMentioned?: number;
    /** Why a comment was refused: a fixed word (see `log.ts`), never an id. */
    reason?: string;
  };
};

export type McpDeps = {
  access: McpAccess;
  features: McpFeatures;
  /** Link to a space page, built from the slug and the app base URL, never from content. */
  spaceUrl(slug: string): string;
  /** Link to a proposal page, built from the two slugs and the app base URL, never from content. */
  proposalUrl(spaceSlug: string, proposalSlug: string): string;
  /** Link to a signal on the space's signals page, built from the two slugs and the app base URL, never from content. */
  signalUrl(spaceSlug: string, signalSlug: string): string;
  /** Link to a person's profile page, built from their profile slug and the app base URL. */
  personUrl(personSlug: string): string;
  /** Link to a Messages chat, built from the room id and the app base URL; optional message. */
  chatUrl(roomId: string, messageId?: string): string;
  /** Link to a quest page, built from the two slugs and the app base URL, never from content. */
  questUrl(spaceSlug: string, questSlug: string): string;
  /** Link to a quest task page, built from the three slugs and the app base URL. */
  questTaskUrl(spaceSlug: string, questSlug: string, taskSlug: string): string;
  /**
   * Link to a quest draft: the app's create-quest form opened on the draft, built from the space
   * slug, the draft id and the app base URL, never from content.
   */
  questDraftUrl(spaceSlug: string, draftId: number): string;
  /**
   * Link to a proposal draft: the app's create form of that proposal type opened on the draft,
   * built from the space slug, the type key, the draft id and the app base URL, never from content.
   */
  proposalDraftUrl(
    spaceSlug: string,
    proposalType: string,
    draftId: number,
  ): string;
  /** Link to a space’s Compass tab, optionally opened on one section. */
  compassUrl(spaceSlug: string, sectionKey?: string): string;
  /** Link to a space’s Pipeline tab. */
  pipelineUrl(spaceSlug: string): string;
  /** Link to one Pipeline opportunity. */
  dealUrl(spaceSlug: string, dealId: number): string;
  /** Link to a core contributor's detail page in a space. */
  coreContributorUrl(spaceSlug: string, personSlug: string): string;
  /** Link to the Compass propose form in Hypha, optionally with sections preselected. */
  compassProposeUrl(spaceSlug: string, sectionKeys?: readonly string[]): string;
  log(entry: ToolCallLog): void;
  /**
   * Keep the function alive until `work` settles after the response was sent (the platform's
   * post-response hook). Used when a write outlives the deadline, so its outcome is still logged.
   */
  keepAlive?(work: Promise<unknown>): void;
  /**
   * Whether write tools are offered (`MCP_WRITES_ENABLED`, the same switch that lets the
   * authorization server grant the write scope). Off or absent: they are not registered at all.
   */
  writesEnabled?: boolean;
  /** Per-tool deadline in milliseconds. */
  deadlineMs?: number;
  clientId?: string | null;
  now?: () => number;
};
