# Hypha Web — Performance Architecture Evaluation

**Date:** 2 January 2027
**Code:** `hypha-dao/hypha-web` at `main` `1af35096f` (after #3166, #3169, #3171)
**Production data:** profiling of `https://app.hypha.earth` on 2 January 2027, supplied with the brief
**Scope:** evaluation only. No application code was changed.

How to read this document:

- Every code claim carries a file path and line number checked against `1af35096f`.
- Every timing is from the supplied production profile. Nothing was re-measured here.
- Targets in sections 1 and 6 are estimates, not measurements.
- Where something could not be confirmed from code it is marked **unverified** and listed in section 7.
- A first-pass evaluation came with the brief. Section 8 lists where this document corrects it.

---

## 1. Executive Summary

### Diagnosis

Hypha Web is a client-rendered single-page app delivered through the Next.js App Router. The server renders the page frame and a skeleton. Everything a person came to read is fetched and painted by the browser after the whole JavaScript application has loaded and started.

Five things follow from that, and together they explain all three complaints:

1. **Content cannot paint before the app has booted.** The proposal is in the HTML as data, but three separate pieces of code stop the server from rendering it (section 3). Home has no server data at all.
2. **The boot is very heavy.** Every signed-in page loads Privy, the smart-wallet provider, wagmi, the Matrix SDK with a full account sync, the closed chat panel, the closed AI panel and the call dock. That is 11.4 MB of JavaScript and 3–4 s of blocked main thread on desktop, 10–17 s on a phone.
3. **Each screen asks for far more than it shows.** A single proposal requests every space on the platform (826 KB), every document of the space twice over, every token and every member.
4. **The API is slow per call.** Handlers read the blockchain live on each request, repeat the same database reads, and load whole spaces to find one id. Three hot columns have no index.
5. **Nothing is cached anywhere.** Three separate calls in the root layout force every page to be rendered per request, and 382 KB of translations are embedded in every HTML response.

The iPhone login hang is the same problem seen from a different angle: the return from Google is a cold load of the whole app, and the moment sign-in succeeds the app starts everything at once while Privy's success screen is waiting on a timer.

### Where we are and where we can get to

Measured today (signed in, 86 spaces, 350+ chat rooms):

| Flow | Desktop cold | Desktop warm | Phone cold (slow 4G, 4× CPU) | Phone warm |
|---|---|---|---|---|
| Proposal: body visible | 2.27 s | 2.58 s | 15.38 s | 17.97 s |
| Proposal: own vote visible | 5.82 s | 2.52 s | 17.72 s | — |
| Space overview: content | 2.34 s | — | 14.81 s | 5.97 s |
| Home: content | 6.94 s | 5.95 s | 26.23 s | 15.04 s |
| iPhone Google login: modal closed | — | — | 19.89 s (13.43 s on a fast network) | — |

Estimated after each phase of the plan in section 6 (phone figures are slow 4G, 4× CPU):

| Flow | Today | After phase 1 | After phase 2 | After phases 3–4 |
|---|---|---|---|---|
| Proposal body, desktop | 2.3 s | 1.0–1.5 s | 0.6–0.9 s | under 0.6 s |
| Proposal body, phone | 15.4 s | 8–11 s | 2–3 s | 1.5–2.5 s |
| Overview content, phone | 14.8 s | 9–11 s | 3–4 s | 2–3 s |
| Home content, desktop | 6.9 s | 3–4 s | 1.0–1.5 s | under 1 s |
| Home content, phone | 26.2 s | 14–18 s | 4–6 s | 2.5–3.5 s |
| iPhone login, modal closed | 13.4–19.9 s | 10–16 s | 9–14 s | 4–6 s |
| JavaScript per page (decoded) | 11.4 MB | ~10 MB | ~9 MB | 3–4 MB |

Two points about these numbers:

- **The phone only becomes fast when content is painted by the server (phase 2) and the boot is put on a diet (phase 3).** Phase 1 removes waste but cannot fix a 15 s boot.
- **The login hang needs phase 3.** Its floor is Privy's own 1.4 s success timer plus the cold boot. Phase 1 shortens what comes after "Successfully connected", not what comes before.

---

## 2. Deep-Dive: Why iPhone Privy/Google Login Hangs on "Successfully connected"

### The sequence

**Step 1 — The return from Google is a cold load of the whole app.**
Google redirects to the page the person left, with `?privy_oauth_state=…&privy_oauth_provider=google&privy_oauth_code=…`. There is no dedicated callback route, so the full root layout boots: `apps/web/src/app/(main)/layout.tsx:292-317` mounts `AuthProvider`, `SwrProvider`, the theme, the 382 KB message catalog, `PrefetchMainTabs`, `NotificationSubscriber`, `ConditionalMatrixProvider`, and below them the panels and header.

`AuthProvider` (`packages/authentication/src/provider.tsx:40-48`) is `PrivyProvider` → `SmartWalletsProvider` → `EvmProvider`. Privy's provider module alone is 694 KB minified and statically imports `@coinbase/wallet-sdk`, `jose`, `viem` and the Turnstile widget (`@privy-io/react-auth@2.20.0`, `dist/esm/privy-provider-*.mjs`).

**Step 2 — Privy can only start the sign-in after the app has hydrated.**
In Privy 2.20.0 the code exchange is not started by a script. It is started by React effects, in this order:

1. The provider's init effect reads the address (`privy_oauth_code`, `privy_oauth_state`, `privy_oauth_provider`), starts the auth flow and opens the modal on the OAuth status screen.
2. That screen's own effect calls `loginWithOAuth(provider)`, which sends `POST /api/v1/oauth/authenticate`.

So the request needs: all root scripts downloaded and run, the root tree hydrated, Privy's init effect, then a second render and effect for the modal screen. On the emulated iPhone the main thread is blocked for 10.4 s of the first 13.4 s (33 long tasks), so that chain does not complete until **8.97 s** (fast network) or **16.99 s** (slow 4G).

The existing hold (`packages/authentication/src/oauth-return.ts:15-41`) keeps the Matrix engine and screen prefetch from *starting* during this time. It does not make the boot lighter: the same scripts are still downloaded, parsed and hydrated.

**Step 3 — Success starts a timer in Privy and a stampede in the app, on the same thread.**
When the exchange succeeds, Privy's OAuth status screen shows "Successfully connected with Google / You're good to go!" and then waits a hard-coded **1,400 ms** before closing the modal (`rr=1400`, used as `setTimeout(() => closePrivyModal(...), rr)` in the same file). That is the floor: the measured 1.93 s with mocked instant APIs is 1.4 s of Privy's timer plus about 0.5 s of blocked thread.

At the same instant `authenticated` becomes true, and the app releases everything it was holding:

| What starts | Where | Cost |
|---|---|---|
| Matrix engine | `apps/web/src/components/conditional-matrix-provider.tsx:47-49` (`if (isAuthenticated) { setStarted(true) }`) | SDK chunk, `/api/matrix/token`, IndexedDB open, full sync of 350+ rooms (`packages/core/src/matrix/client/providers/matrix-provider.tsx:739-784`) |
| Screen prefetch | `apps/web/src/components/prefetch-main-tabs.tsx:47` (`holdMs = isAuthenticated ? 0 : …`), `:73-88` | up to 8 whole-screen RSC requests |
| Energy warm-up | `prefetch-main-tabs.tsx:90-114` | one `/energy` request; this effect is not held at all |
| Token and profile | `packages/core/src/people/client/hooks/useJwt.ts:19-40`, `use-me.ts:30-46` | `/people/me`, then everything keyed on the token |
| Header requests | `packages/epics/src/people/components/button-profile.connected.tsx:96,127`; `my-connections.tsx:1487-1505`; `connect-agent/use-connect-agent-availability.ts:16` | `/people/me/intelligence` (4.8 s), `/message-inbox-context` (4.4 s), `/connect-agent` (3.0 s) |
| Wallet activation | `packages/authentication/src/use-authentication.ts:54-62` | runs in every component that calls `useAuthentication()` — 153 call sites in 138 files |
| Closed panels | `apps/web/src/components/deferred-shell.tsx:7-53` | chat panel, AI panel, call dock and their chunks |

A timer callback cannot run while a long task holds the thread, and neither can the modal's closing animation. Every long task in that stampede adds directly to how long the success screen stays up.

**Step 4 — The redirect waits for two slow requests, and is wired twice.**
The post-login redirect lives in `button-profile.connected.tsx:151-269`:

- It returns early until `/people/me` has answered (`:152`).
- If there is no stored space to return to, it also waits for `membershipsReady` (`:205-207`), which is `/people/me/intelligence` — 4.8 s in production.
- Only then does it call `router.replace(nextPath)` (`:201`, `:216`).

The destination is usually Home, which today takes 15–26 s to show content on a slow phone.

`ConnectedButtonProfile` is mounted **twice** in the root layout — once for the mobile header (`layout.tsx:359`) and once for desktop (`layout.tsx:415`, hidden by CSS, still running). Both instances run this effect.

### Why there are four navigations

The profile reports four main-frame navigations. From the code, none of them after the first is a document reload:

1. `t=553 ms` — the document load from Google.
2. `t=2,793 ms` — same address. This is most likely the Next.js router writing its state with `history.replaceState` at hydration. **Unverified**; Playwright's `framenavigated` fires for same-document navigations too.
3. `t=10,659 ms` — the address without the OAuth parameters. This is Privy: its cleanup does `searchParams.delete(...)` then `window.history.replaceState({}, "", url)`, in the `finally` of the code exchange.
4. `t=12,763 ms` — the post-login `router.replace` from step 4.

So the count is not itself a cost. What it shows is the timeline: hydration at 2.8 s, exchange done at 10.7 s, redirect at 12.8 s.

### Why #3168 did not fix it

#3168 delayed the Matrix token request. The hang has three parts, and that touches none of them:

- **Before success (9–17 s):** the cold boot. Unchanged.
- **The floor (1.4 s):** Privy's timer. Not ours to change from outside.
- **After success:** the token is one of more than a dozen things released at once. The engine chunk, the panels, the prefetch, the header requests and the 153 wallet effects still run.

### What would fix it

- A dedicated callback route in its own route group with a minimal layout: Privy only, no Matrix, no panels, no prefetch, no header. The `(auth)` route group already exists at `apps/web/src/app/(auth)`. This attacks the 9–17 s.
- A single post-login settle gate that every background starter reads: start only when signed in, the modal is closed and the thread has been idle. This attacks the time after success.
- Decide the destination without `/intelligence`: the stored return path or the last visited space is already enough in most cases (`:190-203`).
- Mount the profile logic once; render two presentations from it.

---

## 3. Deep-Dive: Why the Compass Proposal Page Is Still Slow on Desktop & Mobile

Route: `apps/web/src/app/(main)/[lang]/dho/[id]/@aside/agreements/proposal/[documentSlug]/`.

### 3.1 The proposal is in the HTML but cannot be painted from it

#3171 added a server read: `page.tsx:23-25` calls `loadProposalSeed`, which reads the document from Postgres and the proposal's on-chain state (waiting up to 1.5 s, `apps/web/src/lib/proposal-seed.ts:12,67-70`). That is why title, body and quorum appear in the raw HTML. They are there as data for the browser, not as rendered markup. Three things each independently prevent the server from rendering them:

1. **The seed is applied in an effect.** `proposal-seed.tsx:21` uses `usePromiseValue`, which resolves the promise inside `useEffect` (`packages/epics/src/common/use-promise-value.ts:17-29`). Effects do not run on the server, so the server render always sees no data and emits the skeleton.
2. **The whole proposal sits inside a Radix portal.** `packages/epics/src/common/proposal-overlay-shell.tsx:217-218` wraps the content in `DialogPrimitive.Portal`, which renders nothing until it has mounted in the browser.
3. **A hook in the proposal reads `window` during render.** `ProposalDetail` calls `useDbSpaces` (`packages/epics/src/proposals/components/proposal-detail.tsx:608`), and that hook runs `new URL('/api/v1/spaces', window.location.origin)` inside `useMemo` (`packages/epics/src/hooks/use-db-spaces.ts:22-23`). On the server that throws.

The result: the body appears only after every script has loaded, the app has hydrated, the effect has run and React has rendered again. That is 2.27 s on desktop and 15.38 s on the phone — the phone figure is the boot time, not a network wait.

### 3.2 The vote bars wait on the chain even though the body does not need it

`proposal-page.tsx:72-73` computes `isProposalDataPending` and `:234` passes `isLoading={isLoading || isProposalDataPending}`. When the server's chain read misses its 1.5 s window, the seed has no on-chain part, and the title and body stay behind the skeleton until the browser's own RPC read returns. The voting form waits further, on `isLoading || !spaceDetails` (`proposal-detail.tsx:1514`), a second chain read that returns the space's full member list.

### 3.3 A single proposal fetches the whole space and the whole platform

| Request | Who asks | What it is used for on this screen |
|---|---|---|
| `GET /spaces?parentOnly=false` (826 KB) | `proposal-detail.tsx:608`; also 8 proposal sub-components and `use-name-for-address.ts:40` | resolving a few space ids and addresses to names |
| `GET /spaces/{slug}/documents/all` (87.5 KB, 3.4 s) plus two chain reads polled every 10 s | `proposal-page.tsx:91-95` and again `proposal-detail.tsx:603-607` | the page uses only `update()`; the detail view scans the whole list to find this one proposal's status (`:754-782`) |
| `GET /tokens` (27.9 KB, 3.2 s) | `proposal-page.tsx:96` | token type for "update token" proposals and resubmit |
| `GET /spaces/{slug}/members` — every page of 100 | `proposal-page.tsx:87-90` → `apps/web/src/hooks/use-members.ts:102-143` | whitelist pickers for resubmit |
| `GET /spaces/{slug}` (85 KB) | `proposal-page.tsx:86`, `proposal-detail.tsx:569`, header | the space id, slug and lead image; the response carries every membership row and every document (section 4, cause 4) |

The rest of the 23 calls come from what renders around the proposal:

- The proposal is an `@aside` parallel route. On a direct visit the space layout (`dho/[id]/layout.tsx:284-288`) also renders the tab underneath, and `@aside/default.tsx` and `@tab` resolve to the agreements list (`@tab/agreements/page.tsx:37-61`, `DocumentsSections`). So the space header, its banners and the full agreements list are all loaded and hydrated behind the overlay.
- `/vaults`, `/context`, `/assets-without-balances` come from the space header and AI panel, not from the proposal.
- `/people/me`, `/intelligence`, `/message-inbox-context`, `/connect-agent` come from the global header (section 2, step 3).

### 3.4 The duplicates are two caches for one address, not the token arriving

The first-pass evaluation attributed the doubled requests to the access token arriving and changing cache keys. The code shows a different cause: the same URL is requested under **different SWR keys**, and SWR dedupes by key, not by URL.

| Endpoint (twice in production) | Key A | Key B |
|---|---|---|
| `/spaces?parentOnly=false` | `[endpoint]` — `use-db-spaces.ts:37` | the bare string — `ai-panel-header.tsx:99` (waits for the profile, hence the later start), `my-spaces-switcher-menu.tsx:45`, `use-member-named-spaces.ts:25`; and a third, `[endpoint, jwt]` — `useJoinSpaceProposalHandler.ts:43-45` |
| `/spaces/{slug}/organisation` | the bare string — `connected-menu-top.tsx:124` | `[endpoint, jwt]` — `useOrganisationSpacesBySingleSlug.ts:25-26` |
| `/spaces/{slug}/members?page=1&pageSize=100` | inside the SWR fetcher of `use-members.ts:114-122` | a plain `fetch` loop, no cache — `matrix-discussion-thread.tsx:63-76` |
| `/spaces/{slug}/energy` | `[path]` — `use-space-energy.ts:108-113` | a plain `fetch` in `prefetch-main-tabs.tsx:90-106`, which then writes the same key; nothing stops the two from overlapping |
| `/spaces/{slug}` | the bare string — `useSpaceBySlug.ts:18-21` and `connected-menu-top.tsx:116` (same key) | **unverified**: both known callers share a key, so the second request is either a revalidation or a caller not found |

The 826 KB response parsed twice is a measurable part of the desktop long tasks.

### 3.5 Most of the 78 RPC calls are five event watchers polling once a second

`proposal-page.tsx:80` calls `useVote`, which calls `useProposalEvents` (`packages/core/src/governance/client/hooks/useVote.ts:36`). For a signed-in viewer that hook opens **five** `publicClient.watchContractEvent` subscriptions (`useProposalEvents.ts:207, 237, 267, 297, 319`) for `ProposalExecuted`, `ProposalRejected`, `ProposalExpired`, `MemberJoined` and `ProposalCreated`.

- The client talks to Alchemy over HTTP (`packages/core/src/common/web3/public-client.ts:12-17`), so viem polls each watcher. On Base with viem 2.31 the default interval works out to 1 s.
- That is about 5 requests a second for as long as the page is open. The profile shows 76 Alchemy calls between 1.47 s and 10.13 s — 8.7 s of five watchers accounts for roughly 45 of them.
- Filter polls are not `eth_call`, so the client's multicall batching (`public-client.ts:8-10`) does not combine them. JSON-RPC batching is not enabled on any transport.
- The effect's dependencies (`:355`) tear down and recreate all five each time the document, the proposal id or the token symbol arrives.
- None of them is needed to display a proposal. They drive side effects that the Alchemy webhooks under `apps/web/src/app/api/webhooks/proposal/` partly already perform on the server.

The remaining calls are reads: proposal details (polled every 10 s until final, `useProposalDetails.web3.rpc.ts:56-57`), space proposals and withdrawn proposals (10 s each), space details, minimum duration, membership (30 s), delegates, and the space header's own membership, payment, visibility and escrow reads.

The two calls to `mainnet.base.org` are the fallback transport (`public-client.ts:15`), used when an Alchemy request errors. **Unverified** which request failed.

### 3.6 "You voted" is the last link of a five-step chain

`packages/core/src/governance/client/hooks/useMyVote.ts:5-9` will not ask for the voters until the profile has an address:

1. App boots and Privy reports ready.
2. `useJwt` fetches the access token.
3. `GET /people/me` — 2.9 s in production.
4. `GET /api/v1/proposal-voters` — itself a server-side multicall.
5. The vote is found in the list by address.

The wallet address is already known at step 1 (`use-authentication.ts:131-140`), so steps 3 and 4 do not need to be in sequence. Desktop shows the vote at 5.82 s; warm, with the profile cached, 2.52 s.

### 3.7 Matrix and Privy on a page that is not about either

- **Matrix, 31 calls:** the engine starts on every signed-in page (`conditional-matrix-provider.tsx:44`), and the proposal's discussion thread is a static import (`proposal-detail.tsx:61`). Section 4, cause 6.
- **Privy, 40 calls:** `SmartWalletsProvider` is mounted at the root with no configuration beyond `defaultChain` (`provider.tsx:41-47`), so the embedded-wallet iframe and its 35 chunks load on every page.
- **16 RSC prefetches:** `prefetch-main-tabs.tsx:73-88` requests up to eight whole screens; the rest are links that scrolled into view. Every one is rendered per request on the server because nothing is cacheable (cause 3).

---

## 4. Root Causes Ranked by Impact

Ranking is by effect on what a person waits for, phone first.

### #1 — Content is painted by the browser after the full app boot

- **Mechanism:** the server sends a frame and a skeleton; data is fetched by client hooks after hydration. Where the server already has the data (the proposal), three pieces of code stop it from rendering it.
- **Code:** section 3.1; Home is entirely client-fetched (`apps/web/src/app/(main)/[lang]/home/page.tsx:23-26`, `_components/use-home-feed.ts:195-206`), and its widgets mount only after the feed arrives (`home-feed-page.tsx:509-519`), which is the measured waterfall of `/home` (4.4 s) then `/drafts`, `/signals`, `/currency-rates`, `/assets`.
- **Measured:** proposal body 15.4 s on the phone with the data in the HTML from the first byte; Home 26.2 s.
- **Why the recent PRs could not fix it:** #3171 moved the first read to the server but kept the paint in the browser ("The screen is unchanged… and still fetches", `page.tsx:12-17`). The time saved is one request, not the boot.

### #2 — The boot is too heavy: everything is mounted everywhere

- **Mechanism:** the root layout mounts the full product on every page.
- **Code:**
  - Wallet stack at the root: `packages/authentication/src/provider.tsx:40-48`, `packages/evm/src/provider.tsx:7-15`.
  - Six shell pieces are code-split but mounted unconditionally (`apps/web/src/components/deferred-shell.tsx:7-53`, used at `layout.tsx:322-353`). The closed chat panel (`packages/epics/src/common/human-right-panel.tsx`, 8,249 lines) brings the timeline, emoji picker with five locale files, the rich-text composer and the call stage. The closed AI panel brings the AI SDK, d3 and forms.
  - The unread badge imports the 4,656-line Messages module (`packages/epics/src/people/components/messages-count-bridge.tsx:5` → `my-connections.tsx`).
  - The header reaches viem and the generated ABI file (`packages/core/src/generated.ts`, 256 KB, 9,731 lines) through `connected-menu-top.tsx:19-20` → `my-spaces-switcher-menu.tsx:13` → `use-member-web3-space-ids.ts:11`.
  - The read-only proposal view pulls the rich-text editor: `proposal-detail.tsx:92` → `quest-rich-text.ts:1` → `packages/ui/src/organisms/editor.tsx:51`.
  - Barrels: `packages/epics/src/index.ts` is 22 `export *` lines; 238 files in `apps/web` import it. No package declares `sideEffects: false`. `optimizePackageImports` (`apps/web/next.config.ts:131-137`) covers the three main barrels but not the relative sub-barrels inside `epics`, nor `@hypha-platform/authentication`.
  - `useAuthentication()` is not a context read: each of its 153 call sites runs `usePrivy`, `useWallets`, `useSetActiveWallet` and four effects (`use-authentication.ts:24-97`).
  - The lockfile holds four versions of viem (2.23.2, 2.31.0, 2.31.4, 2.33.1). **Unverified** how many reach the browser bundle.
- **Measured:** 4.55 MB transferred / 11.38 MB decoded in 170 requests; long tasks 3.7 s desktop, 10.4–16.7 s phone; warm loads are no better (3.6 s) because parse and execute are not cached.
- **Why the recent PRs could not fix it:** they changed *when* pieces start (holds, idle callbacks). On a phone the thread is never idle during boot, so deferred work lands on top of the same load a little later.

### #3 — Nothing is cacheable, and every page carries 382 KB of translations

- **Mechanism:** three independent calls make the root layout dynamic, so every page under `(main)` is rendered per request with `no-store`.
- **Code:**
  - `await cookies()` — `layout.tsx:156`.
  - `getLocale()` with no `setRequestLocale` anywhere in the app — `layout.tsx:175`.
  - Three feature-flag reads that read a cookie — `layout.tsx:179-181`, `packages/feature-flags/src/vercel-toolbar-overrides.ts:39`.
  - The full catalog is passed to a client provider: `layout.tsx:278` and `:308`. `packages/i18n/src/messages/en.json` is 381,992 bytes (100 KB gzipped). This is most of the 442–504 KB of every HTML response. A trimmed shell was tried and reverted (`layout.tsx:275-277`).
  - No `unstable_cache` or `'use cache'` anywhere; React `cache` is used once (`apps/web/src/lib/space-shell.ts:12`).
  - API routes set no `Cache-Control` except the energy route (`api/v1/spaces/[spaceSlug]/energy/route.ts:38-39`).
- **Measured:** `x-vercel-cache: MISS` on every page; proposal HTML took 1,550 ms to fetch; 16 prefetches each pay a full render.
- **Why the recent PRs could not fix it:** removing any one of the three calls changes nothing while the other two remain.

### #4 — API handlers are slow by construction

- **Mechanism and code:**
  - **Every authenticated call starts with four sequential steps.** Privy token verification, then three separate reads of the same `people` row (`packages/core/src/people/server/resolve-person-from-auth-token.ts:50-85`; `people/server/queries.ts:60-68,627-639`). Home and intelligence then read that row a fourth time (`member-home-feed.ts:981-991`, `member-intelligence.ts:1201`).
  - **Each query is its own HTTP round trip.** `packages/storage-postgres/src/db.ts:36` sets `poolQueryViaFetch`, so serial queries add up directly.
  - **`findSpaceBySlug` loads the whole space to find an id.** `packages/core/src/space/server/queries.ts:183-190` loads every membership row and every full document. It is the first step of documents/all, members, energy, vaults, assets, organisation and context. Slim variants exist and are not used there (`:138`, `:208`).
  - **Access is checked on-chain per request.** `apps/web/src/utils/check-space-access.ts:35-37` reads visibility from the chain; the 30 s cache deliberately skips public spaces (`:66-71`), so the common case is never cached. Membership results are never cached.
  - **Every chain read waits 100 ms to batch.** `packages/core/src/common/server/web3-rpc/client.ts:40-48`. In a serial chain that is 100 ms per step.
  - **Missing indexes.** `documents` has only its primary key and a full-text index (`packages/storage-postgres/src/schema/document.ts:49-57`) — nothing on `slug`, `space_id` or `web3_proposal_id`. `spaces` has none on `parent_id` or `web3_space_id`. `memberships` has none leading with `space_id`. Queries on `upper(web3_address)` cannot use the existing `lower(btrim(...))` index.
  - **No region or duration is configured** on any route, and `vercel.json` has none. **Unverified** whether functions run near the database.
- **Per endpoint:**

| Endpoint | Measured | What the handler does |
|---|---|---|
| `/people/me/home` | 4.4 s | Auth chain; member spaces from chain; nine sections in parallel, of which unvoted proposals runs three serial multicalls then pages through up to 2,000 documents with three multicalls per page (`member-home-feed.ts:89-90,253-347`); a visibility multicall over up to 600 candidate spaces (`:843`) |
| `/spaces?parentOnly=false` | 2.4–4.4 s, 826 KB | Every non-archived space, 26 columns, no limit (`queries.ts:28-95`); two live multicalls over all spaces (`get-all-spaces.ts:36-64`); every space carries its full `memberAddresses` array (`:83-87`) |
| `/people/me/intelligence` | 4.8 s | Repeats Home's person and member-space work, then about 15 groups including roster and vote multicalls and a `count(*)` over all investment documents on every call (`member-intelligence.ts:1207-1223`) |
| `/people/me/message-inbox-context` | 4.4 s | Its own uncached chain read of member spaces (`message-inbox-context.ts:304-326`), then a serial chain including a parent walk of up to eight queries (`:451-465`) |
| `/spaces/{slug}/documents/all` | 3.4 s | `findSpaceBySlug` (all documents) → access check (chain) → all documents again, full rows, no limit (`governance/server/queries.ts:386-440`) |
| `/tokens` | 3.2 s | Whole table joined to documents with `count(distinct)` and an 18-column `GROUP BY`, then a second query (`assets/server/queries.ts:11-87`). **Unverified** why this reaches 3.2 s |
| `/documents/{slug}` | 2.4 s for 0.7 KB | One query on `documents.slug`, which has no index — by the schema, a scan of a table with large text columns. **Unverified** against the real plan |
| `/spaces/{slug}` | 85 KB | Returns `findSpaceBySlug` verbatim: all memberships and all documents |

- **Why the recent PRs could not fix it:** they were client-side. A 4.4 s response is 4.4 s however early it is requested.
- **Side finding, not performance:** `GET /api/v1/spaces/{slug}` has no access check (`api/v1/spaces/[spaceSlug]/route.ts:12`, marked `TODO: implement authorization`) and returns every document row of the space, including for non-public spaces. `/organisation` and `/documents/{slug}` carry the same TODO. This needs its own ticket.

### #5 — Screens over-fetch, under mismatched cache keys

- **Mechanism and code:** sections 3.3 and 3.4. The platform-wide space list is requested from about 20 call sites under three key shapes.
- **Measured:** five endpoints fetched twice on one proposal load; `/spaces?parentOnly=false` alone 4.4 s + 2.4 s and 268 KB gzipped.
- **Why the recent PRs could not fix it:** the global `dedupingInterval` (`apps/web/src/components/swr-provider.tsx:44`) only dedupes identical keys.

### #6 — Matrix runs a full account sync on every page

- **Mechanism and code:**
  - Starts in the first render when any session cookie exists — no route or idle condition (`conditional-matrix-provider.tsx:44`).
  - `startClient({ initialSyncLimit: 10 })` with no lazy member loading and no sync filter (`matrix-provider.tsx:784`); the store is IndexedDB (`:739`).
  - A TURN server check and a presence update on every page (`:788`, `:801`).
  - Work across all rooms on every sync: invite acceptance (`:1206-1255`), the header badge's conversation list with six listeners and `loadMembersIfNeeded` per room (`my-connections.tsx:524-531,1318-1323,1420-1441`), mention counts in the closed panel (`human-right-panel.tsx:5877-5882`), a call listener per room (`use-call-membership-registry.ts:190-223`).
  - No server-side unread count exists. The appservice already receives every event (`apps/web/src/app/api/matrix/appservice/transactions/[txnId]/route.ts:29-80`).
- **Measured:** 31 Matrix calls on the proposal, 67 on the overview, running from 2.9 s to 10.1 s.
- **Why #3166/#3168 could not fix it:** they deferred the start for signed-out visitors and delayed one token request. For a signed-in member with 350 rooms the sync itself is the cost.

### #7 — Chain reads from the browser, unbatched and polled

- **Mechanism and code:** section 3.5 for the watchers. In addition:
  - The space header makes its own reads on every space page: membership, delegate, payments, visibility, invite status, and an escrow scan for members (`dho/[id]/layout.tsx:158-282`; `usePendingEscrowDeposits.ts:98-196`).
  - `useUserSpaceState` reads space details **one space at a time in a loop** for a viewer who is not a member (`packages/epics/src/spaces/hooks/use-user-space-state.web3.rpc.ts:112-116`). The Network page reaches the same hook.
  - The browser's RPC address is a public environment variable, so the Alchemy key ships in the bundle; the client is marked `@deprecated Insecure` (`public-client.ts:4-6`).
  - There is no indexer. The Alchemy webhooks send notifications but write no proposal status, tally or membership to the database. `documents.state` has no accepted/rejected/expired value (`schema/document.ts:14-19`).
- **Measured:** 78 calls on the proposal, 22 on the overview, about 50 on Network.

### #8 — Smaller defects worth fixing while there

- `new QueryClient()` is created in the render body (`packages/evm/src/provider.tsx:8`); the sibling file does it correctly (`read-only-provider.tsx:18`). It resets the wagmi cache whenever the root layout is re-delivered. The effect is small: only three components use wagmi read hooks.
- `ConnectedButtonProfile` mounted twice (section 2, step 4).
- `useIsDelegate` passes `Number(undefined)` as a space id (`packages/core/src/space/client/hooks/useIsDelegate.ts:36-38`); the fetcher throws and SWR retries.
- `/spaces/{slug}/context` performs writes on a GET (`packages/core/src/space-context/server/sync-proposal-status.ts:23-93`).
- `chains: [hardhat, base]` puts the local chain first in the wagmi config (`packages/evm/src/config.ts:9`).

---

## 5. Recommended Target Architecture

One principle: **the server paints what a person came to read; the browser loads what they then do.** Every current feature stays. What changes is where each piece runs and when it loads.

### 5.1 Rendering

- **Server-render the read path.** Proposal, space overview, Home and Network render their first screen on the server from Postgres, streamed with Suspense. Client components are the interactive leaves: vote buttons, composer, menus.
- **A direct proposal visit is a page; an in-app open is an overlay.** Use an intercepting route for the overlay and a standalone route for the direct URL. The direct visit then no longer renders the agreements list underneath. Same component, same address, both behaviours kept.
- **Three layers per screen:** a static shell (cacheable), public data (cacheable for seconds, tagged), and a personal layer streamed or fetched after (own vote, membership, unread).
- **Make the shell static.** Remove the three dynamic calls from the root layout: read the session hint in the browser or in a small dynamic leaf, call `setRequestLocale` from the `[lang]` segment, and resolve flags at build time with a dynamic leaf for toolbar overrides.
- **Translations per route.** Pass each screen only its namespaces, and the shell only the shell's. The list of shell namespaces already exists (`packages/i18n/src/messages.ts:64-80`).

### 5.2 Data and API

- **One request context per API call.** Verify the token once, read the person once (one query, not three), and share both through the handler.
- **Slim reads.** Use the existing shell/host-field queries wherever only an id is needed. Add the missing indexes.
- **Screen endpoints, not table endpoints.** One aggregated response per screen (proposal view, Home, overview), built on the server in parallel, in place of 20 small client requests. The Home widgets and the proposal's side data are folded in.
- **Replace the platform space list.** A lookup by ids or addresses (`/spaces?web3SpaceIds=…` already exists) for name resolution, and a paged directory for pickers. No response carries `memberAddresses` unless asked.
- **One query-key helper.** A single function builds the key for each endpoint, so one URL has one cache entry.
- **Cache with tags.** Public reads are cached for 15–60 s and invalidated by tag when a write or a webhook lands.

### 5.3 On-chain state

- **A read model in Postgres.** Store per space: visibility, member set, delegates. Store per proposal: status, tallies, end time, final outcome. Feed it from the Alchemy webhooks that already exist, plus a reconcile job for anything missed.
- **Reads come from the read model; writes and their confirmation stay on-chain.** After a vote, the client confirms against the chain as it does today, then the tag is invalidated.
- **Access checks read the read model**, with a short cache for all visibility levels and immediate invalidation on a visibility change event — which removes the reason public spaces are uncached today.
- **No browser RPC on read paths.** What remains (wallet balances in the wallet, pre-flight checks before a transaction) goes through explicit multicalls. The five watchers are removed in favour of the server webhooks, or at minimum mounted only while a vote is in flight.
- **The RPC key leaves the bundle.**

### 5.4 Sign-in and wallet

- **A dedicated OAuth callback route** with a minimal layout, which completes the exchange and then navigates once to the destination.
- **A session the server can read**, so personal data can be rendered or preloaded server-side without waiting for Privy in the browser. Privy's cookie mode or a first-party session cookie set at the callback. **Needs a decision**, section 7.
- **The wallet stack loads when a transaction starts.** `SmartWalletsProvider`, wagmi and the embedded-wallet iframe mount behind a boundary that opens on vote, transfer, create, or wallet screens. Read-only pages never load them.
- **Auth state in one context**, computed once, read by the 153 call sites.

### 5.5 Matrix

- **Unread counts from the server.** The appservice already sees every event; keep a per-person unread and mention count in Postgres and serve it from one small endpoint, with push for live updates. The header badge reads that.
- **The SDK loads where chat is on screen:** Messages, an opened chat panel, an opened proposal discussion, a call. Not on page load.
- **When it does run:** lazy member loading, a sync filter, and the engine in a worker if it must stay alive across pages for calls.
- **Calls keep working:** an incoming call reaches a person by push, which then starts the engine.

### 5.6 Bundle

- **Closed panels cost nothing.** The chat panel, AI panel, call dock and notification centre load on first open (or on idle after the page is interactive, on a fast connection).
- **No barrels on the client path.** Subpath imports enforced by lint; `sideEffects: false` declared where true.
- **Heavy leaves are lazy:** the editor, d3 views, the discussion thread, emoji picker.
- **A per-route size budget checked in CI**, so the gain is kept.

---

## 6. Phased Implementation Plan

Figures are estimates against the supplied profile. "Phone" is slow 4G with 4× CPU throttling. Effort assumes two engineers.

### Phase 1 — Remove waste (1–2 weeks, low risk)

**Deliverables**

1. Database: indexes on `documents(slug)`, `documents(space_id, state)`, `documents(web3_proposal_id)`, `spaces(parent_id)`, `spaces(web3_space_id)`, `memberships(space_id)`, and one matching the `upper(web3_address)` lookups.
2. API: read the person in one query; replace `findSpaceBySlug` with the slim query in the seven routes that only need an id; cache visibility for public spaces with invalidation on the visibility event; drop the 100 ms batching wait on serial server reads.
3. Proposal: apply the seed during render (React `use` with Suspense) in place of an effect; remove `window` from `useDbSpaces`; stop gating the body on chain data; mount the five watchers only while a vote is in flight; ask for voters with the wallet address in parallel with `/people/me`; load members, tokens and the documents list on Vote/Resubmit/Withdraw.
4. Keys: one key helper; fix the five duplicated endpoints.
5. Login: one settle gate (signed in, modal closed, idle) for the Matrix engine, prefetch, energy warm-up and header requests; redirect without waiting for `/intelligence`; mount the profile logic once.
6. Small fixes: `QueryClient` in state; `useIsDelegate` guard.

**Expected**

| | Desktop | Phone |
|---|---|---|
| Proposal body | 2.3 s → 1.0–1.5 s | 15.4 s → 8–11 s |
| Proposal own vote | 5.8 s → 2–3 s | 17.7 s → 10–12 s |
| Overview content | 2.3 s → 1.5–2 s | 14.8 s → 9–11 s |
| Home content | 6.9 s → 3–4 s | 26.2 s → 14–18 s |
| Network | fewer RPC and API calls; first content largely unchanged | same |
| iPhone login, after "Successfully connected" | — | 1.9 s+ → about 1.5 s (Privy's floor is 1.4 s) |
| API calls on a proposal | 23 → about 12 | |
| RPC calls on a proposal | 78 → under 15 | |
| Long tasks | about −0.3 s (one 826 KB parse gone) | about −1 s |

**Verification:** re-run the same profile script per PR; check `EXPLAIN ANALYZE` for each indexed query; compare request counts per page.
**Rollout:** small PRs, each independently revertible; indexes created concurrently.

### Phase 2 — Server paints the read path (3–4 weeks, medium risk)

**Deliverables**

1. Proposal as a server-rendered page for direct visits, overlay via an intercepting route for in-app opens.
2. Aggregated screen endpoints or server components for Home and the space overview; Home widgets no longer wait for the feed.
3. Static root shell: the three dynamic calls removed; translations per route.
4. Tag-based caching for public reads, with invalidation from writes and webhooks.
5. On-chain read model, first slice: space visibility and members, proposal status and tallies, fed by the existing webhooks plus a reconcile job.
6. The platform space list replaced by id lookup and a paged directory.

**Expected**

| | Desktop | Phone |
|---|---|---|
| Proposal body | 0.6–0.9 s | 2–3 s |
| Overview content | 0.7–1.0 s | 3–4 s |
| Home content | 1.0–1.5 s | 4–6 s |
| Network first content | about 1 s | 3–5 s |
| HTML size | 440–500 KB → 60–120 KB | |
| `/people/me/home` | 4.4 s → under 0.8 s | |
| `/spaces?parentOnly=false` | no longer requested on read paths | |
| Time to interactive on phone | still 10 s or more — content is visible, buttons wake later | |

**Risk:** stale data after a vote or a visibility change. Mitigation: invalidate on the client's own confirmed write as well as on the webhook; keep a short TTL as a backstop; run the read model in shadow mode first, comparing against live reads and logging differences.
**Rollout:** one screen at a time behind a flag, proposal first.

### Phase 3 — Boot diet and auth decoupling (4–6 weeks, medium–high risk)

**Deliverables**

1. Dedicated OAuth callback route with a minimal layout.
2. Wallet stack loaded on transaction intent; auth state in one context.
3. Matrix: server unread counts for the badge; SDK loaded on chat, discussion or call; lazy members and a sync filter when it runs.
4. Closed panels loaded on open.
5. Barrel removal on the client path, lazy heavy leaves, CI size budget.

**Expected**

| | Desktop | Phone |
|---|---|---|
| JavaScript per read-only page | 11.4 MB → 3–4 MB decoded | |
| Long tasks | 3.7 s → under 1 s | 10–17 s → 3–5 s |
| Proposal, Overview, Network content | under 0.6 s | 1.5–2.5 s |
| Home content | under 1 s | 2.5–3.5 s |
| Time to interactive | under 1.5 s | 4–6 s |
| iPhone login: return to modal closed | — | 13.4–19.9 s → 4–6 s, of which 1.4 s is Privy's timer |
| Matrix calls on non-chat pages | 31–67 → 0–1 | |
| Privy calls on read-only pages | 40 → under 10 | |

**Risk:** the first transaction after load has a visible wait while the wallet stack loads (mitigation: preload on hover or focus of any transaction control); incoming calls and badge accuracy without an always-on sync (mitigation: run server counts beside the live client counts and compare before switching).
**Rollout:** callback route first, since it is isolated; wallet boundary and Matrix each behind a flag with a percentage rollout.

### Phase 4 — Finish the structure (ongoing, medium risk)

**Deliverables**

1. Read model extended to delegates, voting power, token metadata and treasury balances; browser RPC removed from all read paths; RPC key out of the bundle.
2. Server-readable session used to render the personal layer on the server, removing the boot → token → profile chain.
3. Remaining screens moved to the same pattern (members, treasury, wallet).
4. Matrix engine in a worker if persistent calls require it.

**Expected:** phone time to interactive under 4 s across the main screens; own vote visible with the proposal body; RPC calls from the browser only during transactions.

---

## 7. Open Questions / Risks / Trade-offs

**To verify in production or the database**

1. Query plans for `/documents/{slug}`, `/tokens`, `/documents/all` and the Home proposal scan. The missing indexes are read from the schema and migrations, not from the live database.
2. Why `/tokens` takes 3.2 s and `/connect-agent` 3.0 s. The code shows two serial queries and a token check respectively; cold starts or region distance would explain the rest. Function region versus Neon region is not set in the repository.
3. Whether Privy's token verification makes a network call per request, and how often functions start cold.
4. The second `/spaces/{slug}` request: both known callers share one cache key.
5. Navigation 2 in the OAuth trace: confirm it is a same-document history update.
6. How much of the 11.4 MB each dependency contributes. No build was run for this evaluation; a bundle analyzer run should precede phase 3 so the order of work follows the real sizes.
7. How many of the four viem versions reach the browser.

**To verify with Privy**

8. Whether the 1.4 s success delay can be configured or skipped — for example by completing the OAuth flow without Privy's modal UI.
9. Whether mounting `SmartWalletsProvider` late preserves the smart-wallet session, and whether the embedded-wallet iframe can be deferred for returning users without breaking wallet creation on first login.
10. Cookie-based sessions on the app's domain, which the server-readable session in 5.4 depends on.

**Trade-offs to decide**

11. **Freshness against speed.** Cached public reads can be up to a TTL behind the chain. The proposal tally is the sensitive case. Recommended: a short TTL, invalidation on write, and a live confirmation after the viewer's own vote.
12. **Read model ownership.** It needs a reconcile job and monitoring. Alchemy webhooks can be delayed or missed; the chain stays the source of truth.
13. **Chat presence.** Without an always-on sync a person is not "online" in chat while reading a proposal. Decide whether presence should come from the app session instead.
14. **First-transaction delay** after the wallet stack becomes lazy (phase 3).
15. **The measurement device.** The phone figures are from desktop Chromium with throttling. Real iOS Safari has a different JavaScript engine and tighter memory limits; real devices should be measured before and after each phase.

**Separate from performance**

16. `GET /api/v1/spaces/{slug}`, `/organisation` and `/documents/{slug}` have no access check. Worth its own ticket, and it interacts with the caching design: a response must not be cached publicly unless it is public.

---

## 8. Corrections to the First-Pass Evaluation

| First-pass claim | What the code shows |
|---|---|
| Duplicate requests happen because the access token arrives and changes SWR keys | The duplicated public endpoints are requested under different key shapes for the same URL, or by plain `fetch` (section 3.4). `useDbSpaces` does not use the token at all |
| The per-render `QueryClient` wipes the wagmi cache on every root re-render and is a top cause | The bug is real (`provider.tsx:8`), but `EvmProvider` only re-renders when the root layout is re-delivered, and only three components use wagmi read hooks. Ranked under #8 |
| The 78 RPC calls come from the document-status and proposal hooks | About two thirds are five event watchers polling once a second (section 3.5). The first pass did not mention them |
| `ProposalSeed` does not prevent refetching, so it does not help | Correct that it refetches by design. The larger issue is that it is applied in an effect, inside a portal, next to a hook that reads `window`, so the server cannot render the proposal (section 3.1) |
| The body is gated on a live RPC | True only when the server's chain read misses its 1.5 s window. In the measured run the body waited on boot, not RPC |
| `await cookies()` makes the layout dynamic | It is one of three such calls (cause 3); removing it alone changes nothing |
| HTML is 500 KB because of scripts and RSC | Most of it is the 382 KB message catalog passed to a client provider |
| The modal freezes for about 1.9 s because of main-thread contention | 1.4 s of that is a hard-coded delay in Privy 2.20.0; the rest is contention |
| Four navigations on OAuth return | One document load and three history updates (hydration, Privy cleanup, post-login redirect) |
| `/spaces/{slug}` is 85 KB of space data | It returns every membership row and every document of the space, with no access check |
| `get-all-spaces.ts:21-78` and `check-space-access.ts:59-65` | Correct findings; the line numbers at `1af35096f` are `:36-64`/`:83-87` and `:66-71`. Layout lines are `:156` and `:278`, not `:157` and `:276` |
| Not mentioned | Missing database indexes; three reads of the person row per call; `findSpaceBySlug` over-fetch in seven routes; 100 ms batching wait; the profile button mounted twice; closed panels mounted on every page; no lazy member loading in Matrix; the editor pulled into the read-only proposal |
