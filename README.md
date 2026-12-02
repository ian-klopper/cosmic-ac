# Cosmic

A ChatGPT/Claude-style chat app built with Next.js, [Trigger.dev AI Chat](https://trigger.dev/docs/ai-chat/overview), Supabase (Auth and Postgres) and Claude.

Each conversation runs as a durable Trigger.dev agent task. Conversations are saved to Postgres, so reloading the page or coming back later reopens them, and a chat keeps streaming through page refreshes, network drops and deploys.

## How it fits together

```
Browser (useChat + useTriggerChatTransport)
   │  1. server actions: createChat / startChatSession / mintChatAccessToken
   ▼
Next.js (src/app/actions.ts)  ── checks the Supabase user owns the chat, mints a session-scoped token
   │                              └─ reads saved messages (as the user, under RLS) to hydrate the page
   │
   │  2. browser streams messages directly to/from Trigger.dev using that token
   ▼
Trigger.dev chat.agent (src/trigger/chat.ts) ──► Claude via @ai-sdk/anthropic
   │
   └─ saves every turn to Supabase Postgres (src/trigger/transcript-storage.ts)
```

| Path                                | What it is                                                     |
| ----------------------------------- | -------------------------------------------------------------- |
| `src/trigger/chat.ts`               | The chat agent: model, system prompt, thinking/effort settings |
| `src/app/actions.ts`                | Server actions the chat transport calls                        |
| `src/lib/auth.ts`                   | Current Supabase user; `requireUserId` for server actions      |
| `src/lib/chat-access.ts`            | Chat ownership: create a chat, check the user owns it          |
| `src/lib/chat-store.ts`             | Loads a saved chat's messages for the page                     |
| `src/lib/transcript-rows.ts`        | Reads `messages` rows as `UIMessage`s (web app and agent)      |
| `src/trigger/transcript-storage.ts` | Saves the conversation to Postgres from the agent              |
| `supabase/migrations/`              | Database schema: `chats`, `messages`, RLS                      |
| `src/app/auth/`                     | Sign-in/out server actions and the OAuth/magic-link callback   |
| `src/proxy.ts`                      | Refreshes the Supabase session cookie on every request         |
| `src/components/chat.tsx`           | Chat UI: message list, composer, stop, new chat                |
| `src/components/message.tsx`        | Renders a message (Markdown, collapsible thinking)             |
| `src/trigger/tools/`                | Agent tools: `webSearch`, `fetchPage`, `callApi`, SSRF guard   |
| `src/trigger/guards.ts`             | Step cap and token budget that stop a runaway tool loop        |
| `src/lib/time-context.ts`           | Server-side message timestamps and the hidden time context     |
| `trigger.config.ts`                 | Trigger.dev project config                                     |

## Getting started

Requires Node.js 20.9+ (22 recommended), a [Trigger.dev](https://cloud.trigger.dev) account, a [Supabase](https://supabase.com/dashboard) project and an [Anthropic API key](https://console.anthropic.com/settings/keys).

1. Install dependencies:

   ```bash
   npm install
   ```

2. Log the CLI in (the project ref is already set in `trigger.config.ts`):

   ```bash
   npx trigger.dev@latest login
   ```

3. Copy the env template to `.env.local` and fill in `TRIGGER_SECRET_KEY` (dashboard → API keys, Development environment), `ANTHROPIC_API_KEY`, and the Supabase project URL, publishable key and secret key. Both Next.js and the Trigger.dev dev worker read this file:

   ```bash
   cp .env.example .env.local
   ```

4. Set up Supabase: create the tables ([Saved chats](#saved-chats)), then configure Auth (see [Authentication](#authentication) below): add `http://localhost:3000/auth/callback` to the allowed redirect URLs and enable the GitHub provider.

5. Run the Trigger.dev worker in one terminal:

   ```bash
   npm run dev:trigger
   ```

6. Run the web app in another:

   ```bash
   npm run dev
   ```

7. Open http://localhost:3000, sign in, and send a message. You should see the reply stream in and a run appear in the Trigger.dev dashboard.

## Agent tools and time awareness

The agent has three tools (`src/trigger/tools/`). It reads untrusted web content, so it must **never** be given a tool that writes, sends or spends without a human approval step.

| Tool        | What it does                                                                                                                     | Needs                   |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| `webSearch` | Tavily search; returns title, URL and a short snippet                                                                            | `TAVILY_API_KEY`        |
| `fetchPage` | Fetches a public URL (every redirect re-checked), converts it to Markdown, falls back to Jina Reader for JS-only pages           | optional `JINA_API_KEY` |
| `callApi`   | Picks an API from a fixed registry (`apis.ts`; Open-Meteo weather to start) with a TTL cache; the model never sees hosts or keys | none for Open-Meteo     |

`fetchPage` refuses non-http(s) URLs, URLs with credentials, `localhost`/internal names, and any host that resolves to a private, loopback, link-local, CGNAT or metadata address (including IPv4-mapped IPv6). **Known gap:** DNS is checked and then resolved again by `fetch`, so a hostile DNS server could rebind between the two. Pin the checked IP into the connection or switch to an allowlist before opening the agent to an audience you don't trust.

`fetchPage` lets the agent choose how much it reads: the first 6,000 characters by default; `focus` (keywords) to get only the best-matching sections from anywhere on the page; `offset` to continue or jump to a heading from the outline it gets for long pages; `maxChars` (500–40,000) for a bigger window. Extracted pages are cached in memory for 10 minutes, so follow-up reads don't re-download them. The cap is 40,000 characters (about 10k tokens) per read.

A tool failure never throws (a throw would make Trigger.dev retry and re-pay every model call). It is returned as `{ error, message, errorId, scope, at }`, logged to the run trace, and shown in the chat as a warning with **Debug info**. One answer is capped at 8 steps and a token budget (`AGENT_TURN_TOKEN_BUDGET`, default 250,000).

**Time.** The server stamps each user message with `metadata.sentAt` (its own clock; the browser's time zone rides along as `metadata.timeZone`). Before each model call a `<time_context>` block (send time, and time since the previous message) is added to the model's copy of every user message. It is never saved, streamed or shown.

Set `TAVILY_API_KEY` (and optionally `JINA_API_KEY`) in `.env.local` for dev and as secret Trigger.dev environment variables for `prod`, then push to `dev` or `main` (the agent deploys automatically, see [Deploying](#deploying)). Set billing limits and alerts in Trigger.dev, and a monthly cap at the LLM provider.

**Free-search budget.** Tavily's free tier is 1,000 searches a month for the whole account, so each `webSearch` first claims one use from a counter in Postgres (`tool_usage`, one row per month, UTC; `claim_tool_use()` is atomic and refuses past the limit). The agent is told how many are left in a hidden `<tool_budget>` block on the newest user message and after each search, and its system prompt tells it to be frugal when low, push back on requests that would burn many, and say so when none are left. The chat shows "Free web searches left this month: N of 1,000" under the composer (amber when low). It counts attempts, so a search that fails after being claimed still uses one. If the count can't be read the search is refused with a visible error (fail closed). Change the limit with `WEB_SEARCH_MONTHLY_LIMIT` (set in both Trigger.dev and Vercel). **Apply `supabase/migrations/20261130000200_tool_usage.sql` before deploying.**

Run the unit tests (SSRF guard, tools, time context, stop conditions) with `npm test`.

## Authentication

Sign-in uses [Supabase Auth](https://supabase.com/docs/guides/auth) with GitHub OAuth and email magic links. Signed-out visitors see a sign-in screen instead of the composer, and every chat server action re-checks the session: a signed-out call throws `UnauthorizedError`, and a call for a chat another user created throws `Not authorized for this chat`.

All Supabase calls happen on the server (server actions, the callback route and the proxy); there is no browser Supabase client, so the Supabase variables have no `NEXT_PUBLIC_` prefix and never reach the browser. Identity comes from `supabase.auth.getClaims()`, which verifies the access token rather than trusting the cookie.

In the Supabase dashboard (Authentication):

- **URL Configuration:** set the Site URL to the production URL, and add each callback URL to Redirect URLs: `http://localhost:3000/auth/callback`, the production `https://<domain>/auth/callback`, and for Vercel previews `https://*-<team-slug>.vercel.app/auth/callback`.
- **Sign In / Providers → GitHub:** enable it with a [GitHub OAuth app](https://github.com/settings/developers) whose callback URL is `https://<project-ref>.supabase.co/auth/v1/callback`. Other providers work the same way: enable them, then add a button that calls `signInWithOAuth` with that provider (see `src/app/auth/actions.ts`).
- **Email:** magic links work out of the box, but Supabase's built-in mailer is heavily rate limited. Configure custom SMTP before launch.

The default magic-link email uses the PKCE flow, so the link must be opened in the browser that requested it. To make links work in any browser, change the Magic Link template to point at `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email`; the callback route handles both.

## Saved chats

Conversations are stored in two Postgres tables in your Supabase project (schema in [`supabase/migrations`](supabase/migrations)):

- `chats`: `id` (the chat id Trigger.dev uses), `user_id`, `title` (the first user message, trimmed), timestamps, plus runtime bookkeeping the agent needs to resume.
- `messages`: one row per message, with the AI SDK `UIMessage` `parts` as `jsonb` and a `status` (`complete`, or `interrupted` for a partial answer).

How it works:

- **Creating a chat:** the `createChat` server action inserts the `chats` row for the signed-in user (always a new one). A chat's session can only start, and a token can only be minted, for a chat the user owns (`requireChatOwner` looks it up). The row is created by the web app, so the agent never has to be told whose chat it is.
- **Saving:** the agent in `src/trigger/chat.ts` uses a [transcript storage](https://trigger.dev/docs/ai-chat/transcript-storage) that writes to Postgres. The user's message is saved when a turn starts and the answer when it ends, from the Trigger.dev worker, so nothing depends on the browser staying open. If a turn fails or is stopped, the partial answer is saved as `interrupted` and shown with a "Response interrupted" marker. Each save is one transaction (`apply_transcript_changes`).
- **Reading:** `/` opens your most recent used chat (or starts a new one) and `/c/<chatId>` opens a specific one (404 unless it's yours). The page loads the messages on the server, as you and under RLS, and hands them to `useChat`. Sending a message in a reopened chat continues it with full context: the agent restores the conversation from Postgres if its run has ended.
- **Access control:** row-level security lets a user read only their own chats and messages, and only create chats for themselves. Users can't write messages at all; only the agent can, with the Supabase secret key (which bypasses RLS) and only through `apply_transcript_changes`, which is not callable by signed-in users. Server actions check ownership again on top of RLS.

### Chat history sidebar

Signed-in users get a sidebar listing their saved chats, newest first:

- **Open a chat:** click it. The URL becomes `/c/<chatId>`, which can be bookmarked or shared between your own devices.
- **New chat:** the button at the top of the sidebar. A chat appears in the list once you've sent its first message.
- **Rename:** hover a chat and click the pencil (always visible on phones), type a new title, press Enter. Escape cancels.
- **Delete:** click the trash icon, then confirm. This removes the chat and its messages from the database and closes its agent session.
- **Phones:** below the `md` breakpoint the sidebar becomes a drawer, opened from the menu button in the header. It closes on selection, on Escape and when you tap outside it.

Screenshots: [`docs/screenshots/chat-history/`](docs/screenshots/chat-history).

### Running migrations

Migrations are applied **automatically**: pushing to `dev` migrates the dev database, pushing to `main` migrates prod ([Deploying](#deploying)). To add one, create `supabase/migrations/<YYYYMMDDHHMMSS>_<name>.sql` (a timestamp later than every existing file) in your branch; it runs when the branch is merged.

- Keep each migration **backward compatible** (add tables and columns; don't drop or rename in the same release). Vercel can finish deploying before the migration job does, so the old and new code must both work for a few minutes.
- A failing migration fails the Deploy workflow (red) and stops before the agent deploys. Fix it with a new migration; never edit one that already ran.
- Locally, or to inspect: `npx supabase link --project-ref <ref>` then `npx supabase db push --dry-run` (shows what would run) or `npx supabase db push`.

### Environment variables

| Variable                   | Where                                          | Used for                                                    |
| -------------------------- | ---------------------------------------------- | ----------------------------------------------------------- |
| `SUPABASE_URL`             | Vercel, and Trigger.dev (`prod`) for the agent | Project URL                                                 |
| `SUPABASE_PUBLISHABLE_KEY` | Vercel                                         | Web app: auth and reading chats as the user                 |
| `SUPABASE_SECRET_KEY`      | Trigger.dev (`prod`) only                      | Agent: saving messages. Bypasses RLS, so keep it off Vercel |

Locally, all three live in `.env.local`, which both Next.js and `trigger dev` read. For dev and prod, add them in the Trigger.dev dashboard (project → Environment Variables, per environment, see [Deploying](#deploying)); they apply to new runs.

## Scripts

| Script                                               | Does                                                            |
| ---------------------------------------------------- | --------------------------------------------------------------- |
| `npm run dev`                                        | Next.js dev server                                              |
| `npm run dev:trigger`                                | Trigger.dev dev worker (runs the chat agent locally)            |
| `npm run build`                                      | Production build of the web app                                 |
| `npm run lint`                                       | ESLint                                                          |
| `npm run typecheck`                                  | Generate Next.js route types and run `tsc`                      |
| `npm run format`                                     | Prettier (with Tailwind class sorting)                          |
| `npm run deploy:trigger:dev` / `deploy:trigger:prod` | Deploy the agent by hand (normally the Deploy workflow does it) |

CI (`.github/workflows/ci.yml`) runs format check, lint, tests, typecheck and build on every pull request, and again before every deploy.

## Deploying

There are two environments, **dev** and **prod**. You never run deploy commands: you merge to a branch.

|                              | Dev                                                                                     | Prod                                                                                |
| ---------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Branch                       | `dev`                                                                                   | `main`                                                                              |
| Web app                      | Vercel preview of `dev` (stable URL `cosmic-ac-git-dev-…vercel.app`)                    | Vercel production                                                                   |
| Agent                        | Trigger.dev project `cosmic-ac-dev` (`proj_qenmuwcajnfevsmzfvpr`), **prod** environment | Trigger.dev project `cosmic-ac` (`proj_ejdmkdskqtwnufgpzhzj`), **prod** environment |
| Database                     | Supabase project `cosmic-ac-dev`                                                        | Supabase project `cosmic-ac`                                                        |
| GitHub Environment (secrets) | `development`                                                                           | `production`                                                                        |

What happens on each push:

1. **Pull request** (into `dev` or `main`): CI runs (format, lint, tests, typecheck, build) and Vercel builds a preview. Nothing else deploys.
2. **Merge to `dev`**: the _Deploy_ workflow (`.github/workflows/deploy.yml`) runs CI, then **migrates the dev database**, then **deploys the agent to the Trigger.dev `cosmic-ac-dev` project**. Vercel redeploys the dev URL at the same time.
3. **Merge `dev` into `main`** (a normal pull request): the same workflow runs against prod: CI, prod migrations, agent to Trigger.dev prod. Vercel promotes the web app.

If a step fails, the workflow stops red (GitHub → Actions) and the later steps don't run: a failed migration never deploys the agent. To roll back, revert the commit and merge the revert (add a new migration if the database changed).

The web app picks its Trigger.dev environment by its `TRIGGER_SECRET_KEY`: the `cosmic-ac-dev` project's `tr_prod_…` key on dev, the `cosmic-ac` project's `tr_prod_…` key on prod. Both start with `tr_prod_`, so check which project the key came from. Never mix them.

### One-time setup

Do each of these once. Nothing here goes in the repo.

**1. Supabase.** Prod is the existing project. Create a second project `cosmic-ac-dev` (same region). For each, copy the Redirect URLs and sign-in settings (Authentication), and use a **separate GitHub OAuth app** for dev (its callback URL is per project).

**2. Trigger.dev** (dashboard → Environment Variables, once in the **`cosmic-ac-dev`** project (Prod environment) and once in the **`cosmic-ac`** project (Prod environment)):

| Variable                                       | Value                                                                                                                  |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY`                            | your Anthropic key                                                                                                     |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY`          | that environment's Supabase project                                                                                    |
| `PROVIDER_KEY_ENCRYPTION_KEY`                  | `openssl rand -base64 32`. **Must equal the same environment's value in Vercel.** Use a different one for dev and prod |
| `TAVILY_API_KEY` (and optional `JINA_API_KEY`) | web tools                                                                                                              |

**3. Vercel** (project → Settings → Environment Variables):

| Variable                                   | Production                               | Preview (scope it to branch `dev`, and set the same for all other previews) |
| ------------------------------------------ | ---------------------------------------- | --------------------------------------------------------------------------- |
| `TRIGGER_SECRET_KEY`                       | the Trigger.dev **prod** key `tr_prod_…` | the **`cosmic-ac-dev`** project's **Prod** key `tr_prod_…`                  |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | prod project                             | dev project                                                                 |
| `PROVIDER_KEY_ENCRYPTION_KEY`              | same as Trigger.dev prod                 | same as the `cosmic-ac-dev` Trigger.dev project                             |

Giving all previews the dev values means a pull-request preview can never touch prod data. Vercel only reads new variables on the next deployment.

**4. GitHub** (repo → Settings → Environments). Create `development` and `production`, each with these secrets:

| Secret                  | Where it comes from                                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SUPABASE_ACCESS_TOKEN` | Supabase → Account → Access Tokens                                                                                                                           |
| `SUPABASE_DB_PASSWORD`  | the project's database password (Project Settings → Database)                                                                                                |
| `SUPABASE_PROJECT_REF`  | that project's reference id (Project Settings → General)                                                                                                     |
| `TRIGGER_ACCESS_TOKEN`  | the Trigger.dev API key for that environment (the `cosmic-ac-dev` project's Prod key for `development`, the `cosmic-ac` project's Prod key for `production`) |

Optionally require your approval on `production`, and under Settings → Branches require the `check` status on `dev` and `main`.

**5. Create the `dev` branch** from `main` and merge pull requests into it. In Vercel, no setting is needed: any non-production branch gets a stable `…-git-dev-…` URL.

**6. Prod migration history (one time).** Prod's migration history was recorded by hand under different version numbers than the files in `supabase/migrations/`, so the first automated prod migration would try to re-run old files. Before the first merge to `main` after this change, baseline it: `npx supabase link --project-ref <prod ref>`, then `npx supabase migration repair --status reverted 20261130155450 20261130161035` and `npx supabase migration repair --status applied 20261130000000 20261130000100`. Confirm with `npx supabase migration list`. (Dev needs nothing: it starts empty.)

### Notes

- The Vercel project uses Vercel Authentication for all deployments except custom domains, so the dev and `cosmic-ac.vercel.app` URLs are only reachable by members of the Vercel team.
- Before making it public (custom domain, or protection turned off), note that anyone can sign up: sign-in proves who someone is, not that they should be using your Anthropic credits. Either restrict sign-ups (Supabase → Authentication → Sign In / Providers → turn off "Allow new users to sign up", then invite users) or add a per-user usage cap first.

### Troubleshooting

Failures are shown in the app with an expandable **Debug info** block (error id, where it failed, the real message and code, time, relevant ids). The same error id is in the logs: search the Vercel runtime logs, the browser console, or the Trigger.dev run trace for it. An agent failure to save or load a chat is sent to the chat and shown as "This conversation isn't being saved".

- **`ApiClientMissingError` in Vercel logs:** `TRIGGER_SECRET_KEY` isn't set for that deployment. Set it and redeploy.
- **`Missing SUPABASE_URL…`:** the Supabase variables aren't set for that deployment. Set them and redeploy.
- **Sign-in returns to "That sign-in link is invalid or has expired":** the link was already used, expired, or (PKCE) was opened in a different browser. A redirect to the Site URL instead of `/auth/callback` means the callback URL isn't in Supabase's Redirect URLs.
- **The chat shows "This conversation isn't being saved", or the sidebar stays empty after you've chatted:** the agent isn't saving. See the next item. Also note the agent runs in Trigger.dev, so deploying the web app alone doesn't change what it does: check that the Deploy workflow for that branch succeeded (GitHub → Actions), or run `npm run deploy:trigger:dev` by hand.
- **You deployed the agent but an existing chat still isn't saved:** a chat's agent run stays on the version it started with, so chats begun before a deploy keep running the old agent. Click **New chat** to get a run on the new version.
- **Replies work but nothing is saved, and the run trace shows `Missing SUPABASE_URL or SUPABASE_SECRET_KEY` (or a `chat … does not exist` / permission error):** the Trigger.dev environment is missing the Supabase variables, or the migration hasn't been applied. Saving is best-effort, so the chat itself keeps working while it fails.
- **No reply, and the run trace shows `invalid x-api-key`:** the agent's `ANTHROPIC_API_KEY` in Trigger.dev is wrong. A valid key starts with `sk-ant-` (from console.anthropic.com → API keys).
- Run traces are in the Trigger.dev dashboard, or via `npx trigger.dev@latest runs list --env prod` and the Trigger.dev MCP server's `get_run_details`.

## Roadmap ideas

- Per-user daily message cap to bound Anthropic spend
- Reconnect to an answer that's still streaming after a reload (`resume`)
- Model picker and per-chat settings
- Tools: web search, file uploads, code execution
- Head Start for faster first replies ([docs](https://trigger.dev/docs/ai-chat/fast-starts))
