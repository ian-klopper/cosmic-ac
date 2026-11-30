# Cosmic

A ChatGPT/Claude-style chat app built with Next.js, [Trigger.dev AI Chat](https://trigger.dev/docs/ai-chat/overview) and Claude.

Each conversation runs as a durable Trigger.dev agent task. History lives server-side, and a chat keeps streaming through page refreshes, network drops and deploys.

## How it fits together

```
Browser (useChat + useTriggerChatTransport)
   │  1. server actions: createChat / startChatSession / mintChatAccessToken
   ▼
Next.js (src/app/actions.ts)  ── checks chat ownership, mints a session-scoped token
   │
   │  2. browser streams messages directly to/from Trigger.dev using that token
   ▼
Trigger.dev chat.agent (src/trigger/chat.ts) ──► Claude via @ai-sdk/anthropic
```

| Path                         | What it is                                                     |
| ---------------------------- | -------------------------------------------------------------- |
| `src/trigger/chat.ts`        | The chat agent: model, system prompt, thinking/effort settings |
| `src/app/actions.ts`         | Server actions the chat transport calls                        |
| `src/lib/chat-access.ts`     | Temporary anonymous ownership check (replace with real auth)   |
| `src/components/chat.tsx`    | Chat UI: message list, composer, stop, new chat                |
| `src/components/message.tsx` | Renders a message (Markdown, collapsible thinking)             |
| `trigger.config.ts`          | Trigger.dev project config                                     |

## Getting started

Requires Node.js 20.9+ (22 recommended), a [Trigger.dev](https://cloud.trigger.dev) account and an [Anthropic API key](https://console.anthropic.com/settings/keys).

1. Install dependencies:

   ```bash
   npm install
   ```

2. Log the CLI in (the project ref is already set in `trigger.config.ts`):

   ```bash
   npx trigger.dev@latest login
   ```

3. Copy the env template to `.env.local` and fill in `TRIGGER_SECRET_KEY` (dashboard → API keys, Development environment) and `ANTHROPIC_API_KEY`. Both Next.js and the Trigger.dev dev worker read this file:

   ```bash
   cp .env.example .env.local
   ```

4. Run the Trigger.dev worker in one terminal:

   ```bash
   npm run dev:trigger
   ```

5. Run the web app in another:

   ```bash
   npm run dev
   ```

6. Open http://localhost:3000 and send a message. You should see the reply stream in and a run appear in the Trigger.dev dashboard.

## Scripts

| Script                   | Does                                                 |
| ------------------------ | ---------------------------------------------------- |
| `npm run dev`            | Next.js dev server                                   |
| `npm run dev:trigger`    | Trigger.dev dev worker (runs the chat agent locally) |
| `npm run build`          | Production build of the web app                      |
| `npm run lint`           | ESLint                                               |
| `npm run typecheck`      | Generate Next.js route types and run `tsc`           |
| `npm run format`         | Prettier (with Tailwind class sorting)               |
| `npm run deploy:trigger` | Deploy the agent to Trigger.dev's `prod` environment |

CI (`.github/workflows/ci.yml`) runs format check, lint, typecheck and build on every push to the default branch and every pull request.

## Deploying

The app is two deployments that talk to each other: the web app on Vercel, and the chat agent on Trigger.dev. Vercel never calls Claude; the agent does.

| Piece   | Where                                                   | Needs                                                  | How it deploys                              |
| ------- | ------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------- |
| Web app | Vercel project `cosmic-ac`                              | `TRIGGER_SECRET_KEY` = the **prod** key (`tr_prod_…`)  | Automatically on push to the default branch |
| Agent   | Trigger.dev project `proj_ejdmkdskqtwnufgpzhzj`, `prod` | `ANTHROPIC_API_KEY` (and optionally `ANTHROPIC_MODEL`) | `npm run deploy:trigger` (manual)           |

- Set each variable in its own dashboard. Vercel only reads new variables on the next deployment, so redeploy after changing them. Trigger.dev variables apply to new runs, so start a **New chat** after changing them.
- Deploy the agent whenever `src/trigger/` changes. Pushing only redeploys the web app.
- The Vercel project uses Vercel Authentication for all deployments except custom domains, so `cosmic-ac.vercel.app` is only reachable by members of the Vercel team.

Don't make it public (custom domain, or protection turned off) until real auth replaces `src/lib/chat-access.ts`. Without it, anyone who can load the page can spend your Anthropic credits.

### Troubleshooting

- **`ApiClientMissingError` in Vercel logs:** `TRIGGER_SECRET_KEY` isn't set for that deployment. Set it and redeploy.
- **No reply, and the run trace shows `invalid x-api-key`:** the agent's `ANTHROPIC_API_KEY` in Trigger.dev is wrong. A valid key starts with `sk-ant-` (from console.anthropic.com → API keys).
- Run traces are in the Trigger.dev dashboard, or via `npx trigger.dev@latest runs list --env prod` and the Trigger.dev MCP server's `get_run_details`.

## Roadmap ideas

- Auth and saved conversations (e.g. Supabase), with a chat history sidebar
- Restore chats on reload (`resume` + transcript storage)
- Model picker and per-chat settings
- Tools: web search, file uploads, code execution
- Head Start for faster first replies ([docs](https://trigger.dev/docs/ai-chat/fast-starts))
