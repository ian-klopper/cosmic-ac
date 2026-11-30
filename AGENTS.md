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

## Project notes

Cosmic is a ChatGPT/Claude-style chat app.

- **Stack:** Next.js 16 (App Router, Cache Components), React 19, Tailwind v4, TypeScript.
- **Chat engine:** [Trigger.dev AI Chat](https://trigger.dev/docs/ai-chat/overview). Each conversation is a durable `chat.agent` task (`src/trigger/chat.ts`) that calls Claude through the Vercel AI SDK (`@ai-sdk/anthropic`). There is no chat API route: the browser talks to Trigger.dev through `useTriggerChatTransport` (`src/components/chat.tsx`), authorized by the server actions in `src/app/actions.ts`.
- **Auth:** Supabase Auth (GitHub OAuth + email magic link), server-side only via `@supabase/ssr`. `src/proxy.ts` refreshes the session cookie; `src/lib/auth.ts` (`getCurrentUser`, `requireUserId`) is the only place that reads identity. Every server action must re-check the session itself.
- **Persistence:** chats live in Supabase Postgres (`chats`, `messages`; schema in `supabase/migrations/`, applied by hand). The agent saves each turn through the transcript storage in `src/trigger/transcript-storage.ts` using the secret key; the web app reads and creates chats as the signed-in user under RLS.
- **Ownership:** `src/lib/chat-access.ts` creates the `chats` row and checks the signed-in user owns a chat; a chat's row must exist before its session can start.
- **Two processes in dev:** `npm run dev` (Next.js) and `npm run dev:trigger` (Trigger.dev worker).
- **Checks:** `npm run format:check && npm run lint && npm run typecheck && npm run build` (same as CI).
- Code under `src/trigger/` is bundled by the Trigger.dev CLI, not Next.js. Use relative imports there, and never import it into client code except as `import type`.
