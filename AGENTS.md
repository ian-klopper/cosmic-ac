<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Project rules

- **Everything is tested and judged through the UI.** The owner verifies work by using the app as an end user would, so every PR and every issue must cover the front end and UX, not just the code:
  - **Issues:** write acceptance criteria as what the user sees and does (screens, buttons, states, phone width), plus any back-end work needed to get there. Include empty, loading and error states.
  - **PRs:** use `.github/pull_request_template.md`. It must say what changes on screen, give click-by-click steps to try it (on the Vercel preview), and include screenshots at desktop and phone width. A PR with only back-end changes still says how a user can observe them.
  - **Features need a visible surface.** If a back-end change has no UI yet, add the smallest UI that lets it be tried and measured, or say in the PR why that isn't possible.
  - Say plainly what was and wasn't verified in a real browser, and with which data (mock vs. live).

- **Failures are always loud, with debug information. No silent errors.** If something can fail, the user and the logs must both be told, in a way that points at the cause:
  - **No swallowed errors.** No empty `catch`, no `.catch(() => {})`, no `catch { /* ignore */ }`, and no "best effort" step whose failure is dropped. Every `catch` must log with context (`console.error` in the app, `logger.error` in `src/trigger/`) and then either rethrow, return the error, or show it. A rare, genuinely expected condition may be ignored only with a comment saying why it is safe (e.g. Supabase's cookie `setAll` in a Server Component).
  - **Use the shared error model** (`src/lib/errors.ts`). Server actions the UI calls return `ActionResult` through `guarded()` (`src/lib/guarded.ts`), because Next.js redacts thrown errors in production. Browser code calls them through `callAction()`, which also catches network failures. Every failure carries an error id, where it failed (`scope`), the real message and code, and a time.
  - **Show it on screen.** A failure appears in the UI as a plain-language message plus an expandable **Debug info** block (`ErrorNotice` / `DebugInfo`). Never a blank state, a spinner that never ends, or an empty list that hides a failed load. Include the ids needed to investigate (chat id, run id, error id). The same error id is in the logs.
  - **Background work reports back.** Work the browser can't see (the Trigger.dev agent saving or loading a chat) must tell the user when it fails: record it, send it over the stream (see `src/trigger/problems.ts` and `onBeforeTurnComplete`), and log it to the run trace. Do not rely on the runtime's own "logged and continued".
  - **Fail on missing config, naming it.** A missing env var throws an error that names the variable and where to set it.
  - **Debug info must never contain secrets**: no keys, tokens, cookies or headers. Messages, codes, ids and timestamps only.
  - **Test the failure path**, not just the happy path, and say in the PR how you triggered it.

## Project notes

Cosmic is a ChatGPT/Claude-style chat app.

- **Stack:** Next.js 16 (App Router, Cache Components), React 19, Tailwind v4, TypeScript.
- **Chat engine:** [Trigger.dev AI Chat](https://trigger.dev/docs/ai-chat/overview). Each conversation is a durable `chat.agent` task (`src/trigger/chat.ts`) that calls Claude through the Vercel AI SDK (`@ai-sdk/anthropic`). There is no chat API route: the browser talks to Trigger.dev through `useTriggerChatTransport` (`src/components/chat.tsx`), authorized by the server actions in `src/app/actions.ts`.
- **Auth:** Supabase Auth (GitHub OAuth + email magic link), server-side only via `@supabase/ssr`. `src/proxy.ts` refreshes the session cookie; `src/lib/auth.ts` (`getCurrentUser`, `requireUserId`) is the only place that reads identity. Every server action must re-check the session itself.
- **Persistence:** chats live in Supabase Postgres (`chats`, `messages`; schema in `supabase/migrations/`, applied automatically by `.github/workflows/deploy.yml` on push to `dev` and `main`; keep migrations backward compatible). The agent saves each turn through the transcript storage in `src/trigger/transcript-storage.ts` using the secret key; the web app reads and creates chats as the signed-in user under RLS.
- **Ownership:** `src/lib/chat-access.ts` creates the `chats` row and checks the signed-in user owns a chat; a chat's row must exist before its session can start.
- **Agent tools:** `webSearch`, `fetchPage`, `callApi` live in `src/trigger/tools/` (env: `TAVILY_API_KEY`, optional `JINA_API_KEY`). Tools return structured failures (`src/lib/tool-failure.ts`) instead of throwing, because a throw retries the run and re-pays every model call. Every URL goes through `assertPublicUrl()` (SSRF guard). The agent reads untrusted content: never add a write, send or spend tool without a human approval step. Limits are in `src/trigger/guards.ts`.
- **Free-search budget:** `webSearch` claims one of the month's free uses via `claim_tool_use()` (`tool_usage` table, migration `..._tool_usage.sql`) before calling Tavily, and fails closed if it can't count. The agent sees the remaining count in a hidden `<tool_budget>` block (`src/lib/tool-quota.ts`); the UI shows it under the composer.
- **Time awareness:** `onValidateMessages` stamps `metadata.sentAt` (server clock); `withTimeContext()` adds a hidden `<time_context>` block to the model's copy of user messages only (`src/lib/time-context.ts`). Never put it in UI messages.
- **Unit tests:** `npm test` (Node's built-in runner, `*.test.ts`; relative imports in tested files need `.ts`).
- **Two processes in dev:** `npm run dev` (Next.js) and `npm run dev:trigger` (Trigger.dev worker).
- **Checks:** `npm run format:check && npm run lint && npm test && npm run typecheck && npm run build` (same as CI).
- Code under `src/trigger/` is bundled by the Trigger.dev CLI, not Next.js. Use relative imports there, and never import it into client code except as `import type`.
