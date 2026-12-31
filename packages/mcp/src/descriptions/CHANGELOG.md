# Model-facing text changelog

Every change to `index.ts` in this folder needs a `DESCRIPTIONS_VERSION` bump, a snapshot
update and a line here (K31).

## 1.34.0

- Proposal drafts: a draft is the create form of one proposal type, saved for the signed-in person and visible only to them. New read tools `hypha_list_proposal_types` (every proposal type; with `proposalType`, that type’s fields read from the create form’s own rules), `hypha_list_proposal_drafts` (the person’s own drafts, optional `spaceSlug` and `proposalType`) and `hypha_get_proposal_draft`. New write tools, offered only while writes are on and with the new scope `proposals:write`: `hypha_create_proposal_draft`, `hypha_update_proposal_draft` (sets the given fields, `null` clears one, optional `expectedUpdatedAt`) and `hypha_delete_proposal_draft`. Every result carries the draft’s `url` (the create form opened on it) and `openIssues` (what the form would still ask for). No tool submits a proposal: that stays with the person, in Hypha. Server instructions, the agent guide and the skill say so.

## 1.33.0

- `hypha_list_core_contributors` optional `status`: `active`, `past` (ended or expired, not proposed), or `all`. Omit it to list every role, including proposed, as before.

## 1.32.0

- Core contributor activity: new read tools `hypha_list_core_contributors` (people who hold a core contributor role, by `handle`, never by id) and `hypha_list_core_contributor_updates` (that person’s activity, newest first, with optional `since`/`until` for a time window). New write tool, offered only while writes are on and with `core-contributors:write`: `hypha_post_core_contributor_update` (the signed-in person posts to their own activity only; the same text within 10 minutes returns the existing update; cannot be edited or removed). New error texts and a step-up text for `core-contributors:write`. The agent guide and copyable skill name how to find people, read a time window, and post only to the signed-in person’s own feed.

## 1.31.3

- `truncated` of `hypha_list_chats` and `hypha_list_chat_messages` is now also true when some rooms could not be read right now: those rooms are left out and the rest is returned, instead of the whole call failing. The field text says so and that trying again later may show them. Exception: a room that answers 403 or 404 while the chats are being inspected counts as not visible to this person, as before, and is left out without setting `truncated`. A named `chatId` that cannot be read is still an error.

## 1.31.2

- Pipeline country fields (`hypha_list_deals`, `hypha_create_deal`, `hypha_update_deal`) accept `GB` (United Kingdom) and the exceptionally reserved `EU` (European Union), not only ISO 3166-1 countries.

## 1.31.1

- `mention` of `hypha_create_signal` and `hypha_comment_signal` no longer publishes a `pattern`: ChatGPT refused it and then listed no Hypha tool (#3132). The server runs the same check, and a refused handle now says what to pass instead.

## 1.31.0

- Connected apps with a space choice (`spaceGrants` is a list, not all spaces) only see space-bound Messages chats in spaces chosen for this app, the same closed rule as discussions: space channels, public rooms, signals, proposals, quests (including listed unjoined quest rows), Pipeline, Compass, and Ecosystems. Direct and Network are not owned by a space and stay. A named `chatId` in an ungranted space answers as not found. Server instructions and both Messages tools say so.

## 1.30.0

- `hypha_list_chats` and `hypha_list_chat_messages` now cover the full Messages inbox the user sees in Hypha (Direct, Spaces, Ecosystems, Network), not only direct messages and group chats. New `context` input (`all`, `direct`, `spaces`, `ecosystem`, `network`) matches the Messages switcher; `kind` includes space channels, signals, proposals, quests, Pipeline, Compass, ecosystem and network rooms. Each item names its `context` and a `url` back to that chat in Hypha. Quest-task rooms stay out; unjoined quest channels can be listed but not read. Time windows, paging and read-only access are unchanged.

## 1.29.1

- `hypha_list_chat_messages`: poll from the previous result’s `until`, not `asOf` (`asOf` is when the read started). The paging cursor keeps that window so later pages do not shift as time passes.

## 1.29.0

- New read tools `hypha_list_chats` and `hypha_list_chat_messages`: the signed-in user’s Hypha Messages (direct messages and group chats), not a space’s Signals or Compass discussions. List chats with `kind` (`dm` or `group`), who is in them (profile name and handle), and a link; read messages in a time window (`lookbackHours`, default 24; `since` for polling from a timestamp; `until`; when both `since` and `lookbackHours` are set the later start wins), newest first, paged, with sender, time, text and a link. Access is the chats they have joined in Hypha; archived groups are left out of the list and of an unscoped read, and can still be read by `chatId`. Reading never sends and never joins. New error texts when chat is not connected, for a bad `chatId`, and for an empty time window.

## 1.28.0

- The user's choice of spaces adds access and no longer hides what is public (#2785). In a space the user did not choose, the read tools serve what is publicly listed or open, with the user's own membership, votes and quests there; discussions, quest drafts, Pipeline, `needsMyResponse` and every write still need a chosen space. `hypha_list_spaces`: new `chosen` input (only the chosen spaces) and a `chosen` field on each space, also on `hypha_get_space`; `mine` now includes the user's publicly listed spaces they did not choose. The server instructions, the not-found text and the guide's quest-draft and digest steps say so. `hiddenSpaces` of `hypha_list_members` also counts spaces that could not be checked. New error text for `needsMyResponse` in an unchosen space.

## 1.27.0

- Quest UI parity: `hypha_create_quest_draft` now takes people (`lead`, `members` by `hypha_list_members` `handle`), milestone `owner`/`status`/`tasks` (nested draft tasks with optional `assignee`) and `deliverables`. New read tools `hypha_list_quest_drafts` and `hypha_get_quest_draft` (drafts the user wrote or was invited onto; people by handle, never person ids). New write tools, offered only while writes are on and with `quests:write`: `hypha_update_quest_draft` and `hypha_delete_quest_draft` (delete is author-only). `hypha_update_quest` and `hypha_get_quest` cover the quest settings flags (`stewardHealthSummaries`, `memberUpdateAlerts`, `deliverablesEnabled`); list and get now include the quest’s `board`. Submitting a draft for a vote stays in Hypha (wallet). New error texts for draft conflict, author-only delete, and draft edit/delete timeouts.

## 1.26.0

- Pipeline: new read tools `hypha_get_pipeline_config`, `hypha_list_deals` and `hypha_get_deal` (tracks and stages the space configures; opportunities filtered by track, stage, status, owner or search; full details including notes and contacts without emails or person ids). New write tools, offered only while writes are on and with `pipeline:write`: `hypha_create_deal`, `hypha_update_deal` (including moving between tracks and stages) and `hypha_delete_deal`. Pipeline must be on in the space; the user must be a member or a delegate. People are named by `hypha_list_members` `handle`. New error texts and a step-up text for `pipeline:write`.

## 1.25.0

- Agent onboarding: the server instructions now ask a connected app, on first use, to offer a Quest draft for the current project, periodic Quest progress updates, and a Signals digest, and to wait for a yes. New static resource `hypha://guide/agent` (the step-by-step templates) and prompts `hypha-onboard`, `hypha-quest-from-project`, `hypha-quest-progress`, `hypha-signals-digest`. No new tools.

## 1.24.0

- Quest detail links are now `/quests/quest/<slug>` (and `/quests/quest/<slug>/tasks/<task>`). Tool text that tells the model where to find a quest slug in a Hypha link points at `/quests/quest/` instead of `/quests/`.

## 1.23.0

- New read tool `hypha_get_compass_section_discussion`: the messages of a Compass section’s discussion, newest first, paged; edits applied, deleted messages left out, replies by `messageId`, attachments counted by kind, authors by profile name, mentions by name or `@member`. It reads as the user when they take part, else as a read-only preview for members and delegates; reading adds nobody to a discussion. No summary is made by Hypha. `hypha_list_compass_sections`, `hypha_get_compass_section` and `hypha_comment_compass_section` point to it. The comment timeout texts ask to check with this tool (`isMine`) before retrying.

## 1.22.0

- Compass (#space-context): new read tools `hypha_list_compass_sections` and `hypha_get_compass_section` (Mission, Vision, Strategy, Short-term goals, Key repositories and member-added sections; status filter matching the Compass tabs; official text, working draft, linked proposal, `proposeUrl` for voting in Hypha; no person ids or room ids). New write tools, offered only while writes are on and with `compass:write`: `hypha_create_compass_section` (add or restore), `hypha_update_compass_section` (draft and suggest removal), `hypha_delete_compass_section` (withdraw a suggested addition) and `hypha_comment_compass_section` (one message in the section’s discussion, starts it when it has none). Submitting for voting stays in Hypha (wallet). New error texts and a step-up text for `compass:write`.

## 1.21.0

- Distinct quest-task error when the space roster cannot be read (`assigneesRosterUnavailable`): a transient chain failure is not the same as a space with no members to assign.

## 1.20.0

- Quest management (#2978): new write tools, offered only while writes are on and with `quests:write`: `hypha_update_quest` (title, goal, scope, success criteria, rewards, target date, board, lead, status, health, milestones by `order`, members and deliverables; people named by `hypha_list_members` `handle`; no person ids, proposal-document link or settings flags) and `hypha_delete_quest` (`destructiveHint: true`; lead, or the creator of a still-proposed quest; refused when the proposal has been accepted). `hypha_get_quest` names who can edit or delete. New error texts for lead-only, empty patch, ratified delete, named people, deliverables, rate limit and timeouts.

## 1.19.0

- Quest tasks (#2978): new read tools `hypha_list_quest_tasks` and `hypha_get_quest_task` (checklist, assignees by display name, status, type, milestone order, activity on get; no person ids, avatars or chat rooms; no delete). New write tools, offered only while writes are on and with `quests:write`: `hypha_create_quest_task` and `hypha_update_quest_task` (assignees named by `hypha_list_members` `handle`; milestone by `order`; checklist up to 50). `hypha_get_quest` now includes a compact first page of tasks and says who can edit them. There is no delete; drafts still name no people, so create-draft does not take tasks.
- New error texts for quest-task membership, archived or inactive quests, milestone, assignees, checklist, rate limit and timeouts. The `quests:write` step-up text names task writes too.

## 1.18.0

- `hypha_create_quest_draft`: a draft is visible to space members so they can complete it together in Hypha (it is no longer described as private to the user). The `url` field says space members can open it. The server instructions say the same.

## 1.17.0

- `hypha_create_signal` and `hypha_comment_signal` (#2873): new optional `mention`, up to 10 members or delegates named by the `handle` of `hypha_list_members`. On create, Hypha adds them to the signal's discussion and posts one message that mentions them, as the user, as the app's tag step does; on a comment, they are added and mentioned in the comment (their mentions open the message, shown as names). The signal then comes first for them in `hypha_list_signals` (needs their response) until they reply, react or vote. New result fields `mentioned` (names) and `notMentioned` (name and a fixed reason: `no_chat_account`, `not_added`, `pending`, `discussion_not_ready`, `not_connected`, `already_created`); never an id. The text asks the AI app to name the people who need to respond whenever it proposes a signal or a question, and to show the user that list before writing. The comment text no longer says that mentions are not supported; `hypha_create_signal` no longer says that it notifies nobody; the `hypha_list_members` text points to `mention`. New error texts for a handle that is not a member or delegate, for a space with no on-chain members, and for two people whose handles look the same (nothing is written). The server instructions carry one line on it.

## 1.16.0

- `hypha_list_signals` (#2864): signals that need the user's response come first in `order: relevance`, above the signals they have not gone through and their tags. A signal needs their response when someone mentioned them in its discussion and they have not replied, reacted or voted since (mentions count for 30 days, from when Hypha started recording them). New filter `needsMyResponse`. Such items carry `attention` (`reasons`, for now only `mentioned`, and a fixed sentence in `text`) so the AI app can say why they come first; who mentioned the user is not given. The description of `order` and the "what needs the user" line say so. `hypha_get_signal` does not carry `attention`. `needsMyResponse` returns an error, by cause (chat not connected, session ended, a problem on Hypha's side, or Matrix not answering), when the user's mentions cannot be read, never an empty list; `order: relevance` alone falls back to the usual order.

## 1.15.0

- `hypha_comment_signal`: the error for a chat that is not connected now follows the cause. No chat account yet and an ended chat session say to open the signal's discussion in Hypha (its `url`), as does a chat missing in this environment; an unreadable or mismatched stored token, or a host Hypha cannot place, say that opening it will not help and that it is a problem on Hypha's side for the Hypha team to look at (#2860). The description says the user needs a connected Hypha chat (created when they first open a chat or a discussion in Hypha). The mismatch that made every comment fail with "chat is not connected" is fixed in the server, not in the text.
- `hypha_create_signal`: new result field `participant` (true when this call added the user to the discussion; false means this call did not add them, so for a duplicate they may already be in it); the description says what a false value means.

## 1.14.0

- New write tools (batch 4b of #2610), offered only while writes are on and with `quests:write`, listed after `hypha_comment_signal`: `hypha_create_quest_draft` writes a private quest draft for the user (title and goal required; scope, success criteria, milestones, rewards, target date and board optional; no people), returns its `id` and the `url` of the draft in Hypha's quest form, `duplicate` within 10 minutes for exactly the same fields, at most 25 drafts per space; the text says a draft is not a submission and the user submits it in Hypha. `hypha_post_quest_update` posts one update in the user's name on a quest they lead or belong to (active or paused), optionally about one milestone and with links; confirmed first, not editable or removable.
- The server instructions name the two quest writes and say a draft is not a quest. `hypha_get_quest` says that `viewer.isLead` and `viewer.isMember` decide who can post an update.
- New error texts (not a member or delegate for quests, lead and members only, archived quest, quest not active, unknown milestone, draft limit, draft and update rate limits, draft and update timeouts) and a step-up text for `quests:write`.

## 1.13.0

- New tool `hypha_list_members` (batch 4a of #2610), listed after `hypha_get_my_membership`: who is in a space, members and delegates (delegates who vote for at least one member), with `isMember`, `isDelegate` and `isMe`; people by profile name and handle with a link to their profile, member spaces by slug when the user may see them; `query`, `only` and paging (up to 100, default 50), ordered by name; `counts` for the whole space, including members without a profile and hidden member spaces, which are never listed. The text says that listing and naming notify nobody, and not to store a handle.
- `hypha_create_signal` also starts the signal's discussion, adds the user to it when their Hypha chat is connected, and returns `discussion` (`ready` or `not_ready`).
- `hypha_comment_signal`: a comment on a signal without a discussion starts it (`started: true`) instead of being refused; a `replyTo` there is refused. The error "no discussion yet" is replaced by "could not be started right now".
- `hypha_get_signal_discussion`: a discussion also starts with a comment from an AI app. The server instructions say that a person carries a link to their profile page.

## 1.12.0

- New tool `hypha_get_signal_discussion` (batch 3 of #2610): the messages of a signal's discussion, newest first, paged; edits applied, deleted messages left out, replies by `messageId`, attachments counted by kind, authors by profile name, mentions by name or `@member`. It reads as the user when they take part, else as a read-only preview for members and delegates; reading adds nobody to a discussion. No summary is made by Hypha.
- New write tool `hypha_comment_signal`, offered only while writes are on and with `signals:write`: one message in the user's name, shown to the user and confirmed first, not editable or deletable here, no mentions, optional `replyTo`, `duplicate` within 10 minutes, `joined` when the call added the user to the discussion; not on archived signals or signals without a discussion.
- Boards: the server instructions and the board texts say that Hypha shows boards as "domains"; the field names stay (`board`, `signalBoards`).
- `hypha_list_signals` and `hypha_get_signal` point to the discussion tool. The server instructions name the fourth signal write. New error texts (no discussion yet, chat not connected, members only, not reachable, left or removed, comment not accepted, comment not confirmed, reply not found, archived, comment rate limit); the write refusal and the step-up text add "comment on".

## 1.11.0

- New write tools, offered only while writes are on and with `signals:write` (#2775, batch 2 of #2610): `hypha_update_signal` (title, description, tags, type, board, archive; only the given fields change; title, description, tags, type and archive are creator only, the board any member or delegate; an archived signal only unarchived, on its own; legacy task fields not editable; nobody notified) and `hypha_vote_signal` (up, down or remove on up to 20 signals of one space, an optional share of the voting power in token spaces, item-by-item results with `changed`, the totals after the vote and `votingMode`; the text says to propose and wait for the user's confirmation before voting).
- `hypha_create_signal`: new optional `board` (a slug from `hypha_get_space` `signalBoards`) and `initialVote` (a share; off unless the user asked), with `board` and `initialVote` in the result; a duplicate casts no vote again.
- `hypha_list_signals` `updatedSince`: edits made with `hypha_update_signal` (title, description, type, archived state) count as updates; title and description edits made in the app still do not. `hypha_vote_signal` `items`: `upvotes` can be null when the totals could not be read, and the vote still stands; `vote` is `unknown` for a signal this call did not vote on when the totals could not be read. `hypha_create_signal` `initialVote.outcome`: new `voting_power_unavailable`.
- `hypha_vote_signal`: not marked idempotent (the same share can write a new amount after the user's voting power changed); a failed voting-power read no longer stops removals: up and down votes get the item outcome `voting_power_unavailable` and `votingMode` is null. `hypha_update_signal`: a field that is not listed is refused instead of dropped.
- Signal kinds: `hypha_create_signal` and `hypha_update_signal` offer the six kinds the app offers when creating a signal (`Need`, `Resource`, `Opportunity`, `Risk`, `Tension`, `Insight`, #2811); `Action`, `Impact` and `Bug` are no longer offered (older signals keep them).
- Server instructions: the write sentence names the three signal writes and asks for the user's confirmation before writing. New error texts (creator-only per field, archived signal, a change made meanwhile, unknown board, no linked wallet, edit rate limit, vote and edit timeouts); the write refusal and the step-up text say "create, edit and vote on signals".

## 1.10.0

- New tools `hypha_get_signal` (one signal with its whole description, its board, the votes and the user's own vote, voters counted and never named; `priority` sits in the legacy `taskFields` group) and `hypha_get_quest` (one quest as the list gives it in full, plus a page of its update posts with kind, author name, milestone, text, plain web links and origin), listed after their list tools (#2775, batch 1 of #2610).
- `hypha_list_signals`: new inputs `notVotedByMe`, `minVoters` and `relevanceLookbackDays`; new orders `mostvoters` (by number of voters, up minus down, each person once), `leastrecentlyupdated` and `relevance` (not gone through by the user first, then the tags they use, then group support, then newest); `mostupvoted` is now described as by voting power. Each item carries a first-class `board` (with its name), `upvotes.netVoterCount` and `viewer.votingPower`; the summary has a top-level `byBoard`. The board is no longer described as legacy; `priority` is now described as legacy (item field, filter, summary), with votes named as the way to judge what matters; the legacy group keeps status, assignees and due date. `updatedSince` says what counts as an update.
- `hypha_list_quests`: new inputs `updatedSince`, `notUpdatedSince`, `hasOverdueMilestone` and `order` (`recentactivity`, the default, now by the later of the latest update post and the quest's own last change, so an edit after the last post counts too; `newest`; `targetdate`); the text says what counts as an update and that `counts` ignores those filters.
- `hypha_get_space`: new `signalBoards` (the boards a space groups its signals into, the default flagged, archived ones left out; no statuses).
- Slugs: the server instructions and every tool now say to use a slug the user gave directly, and to search with `hypha_list_spaces` `query` only by name (it searches titles and descriptions, not slugs).
- Links: the server instructions and every `userText` group say that links in user text are replaced with "(link removed)" and that the item's own `url` is always given.
- The not-found error is one neutral text for every tool: "Not found, or you do not have access to it. Check the slugs."

## 1.9.0

- New tool `hypha_create_signal` (#2744), the first write: creates a signal in a space where the user is a member or a delegate, offered only while writes are switched on and listed last. The text says to use it only when the user asked, to confirm a drafted title, description or type with the user first, to take links only from the user's request, that Hypha records the app in `origin` and adds no tag and no notification, and what `duplicate: true` means. The server instructions no longer say that everything is read-only; they name the one write tool. A write that runs past the deadline answers that the signal may or may not have been created and how to check, instead of the generic timeout text.

## 1.8.0

- `hypha_list_quests`: each quest carries an `origin` (`kind` and the client's self-declared `clientName`, #2724), explained with the same text as on `hypha_list_signals`. The updates of a quest are not returned, so their origin is not either.

## 1.7.0

- `hypha_list_signals`: each item carries an `origin` (`kind` and the client's self-declared `clientName`, #2724). The text lists the kinds, says the name is unverified, and says that for `space_key` signals the creator is the author the app named, not verified by Hypha.

## 1.6.0

- New tool `hypha_list_quests`: the quests of one space (commitments, with goal, scope, milestones, deliverables, members, health and the linked proposal). The text explains that `status` is as stored and a read never changes it, the `mine` and `text` inputs, and `includeProposalStatus`. The server instructions now say that quests carry a `url` too.

## 1.5.0

- New tool `hypha_list_signals`: the signals of one space, with filters, a summary of the whole filtered set and a legacy `taskFields` group. The text says a signal commits nobody and points to quests for commitments. The server instructions now say that signals carry a `url` too.

## 1.4.0

- `hypha_list_spaces`: new `mine` input (default false). With `mine: true` only the spaces where the user is a member or a delegate are returned, still limited to what the user can see; `total` counts that set. The tool text says when to use it (to answer which spaces the user belongs to) instead of checking spaces one by one.

## 1.3.0

- Text that stands alone for an assistant outside any Hypha repo: the server instructions now say what a sub-space is, that `slug` is the identifier and `title` the display name, how members and delegates differ, and what "visible to you" means; every tool that takes a slug says never to guess it and to find it with `hypha_list_spaces` and `query` first; `hypha_list_spaces` says how to find a space by name, to ask the user when several match, and what `total` counts; `hypha_get_my_membership` says `isMember` and `isDelegate` are independent. The word "quest" now appears only where the `label` is explained.
- Description excerpts and full texts are cut at a word boundary, and a dangling markdown marker is dropped.

## 1.2.0

- `hypha_list_proposals`: new `description` input (`none`, `excerpt` by default, `full`); excerpt is about 500 characters, full is up to 10,000, both flagged in `truncated`; full lowers the page size to 10. The tool text states the default and when to switch.

## 1.1.0

- Added `hypha_get_space`, `hypha_list_proposals` and `hypha_get_my_vote`; tool order is now list spaces, get space, list proposals, get my membership, get my vote.
- `hypha_list_proposals` items carry an additive `label`; the description explains that a `Quest` label marks an agreement that proposes a quest, a commitment someone is accountable for.
- The tally text says that when no voting power was counted at the snapshot, quorum and unity count as reached, as the contract resolves it (decided: follow the contract).
- Server instructions: proposals and agreements are identified by slug too, and carry a `url`.
- Every tool description now states it is read-only.
- Tool error text for not found now says "Space or proposal".

## 1.0.0

- First release: server instructions, `hypha_list_spaces`, `hypha_get_my_membership`.
- Output of `hypha_list_spaces`: `governance.exitMethod` is not exposed (the product hardcodes one value and nothing reads it). 1.0.0 was never released, so no version bump.
