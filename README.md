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

3. Copy the env template and fill in `TRIGGER_SECRET_KEY` (dashboard → API keys, Development environment), and `ANTHROPIC_API_KEY`. Next.js reads `.env.local` and the Trigger.dev dev worker reads `.env`, so create both:

   ```bash
   cp .env.example .env.local
   ```

   ```bash
   cp .env.example .env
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

CI (`.github/workflows/ci.yml`) runs format check, lint, typecheck and build on every push to `main` and every pull request.

## Deploying

- **Agent:** `npm run deploy:trigger`. Set `ANTHROPIC_API_KEY` (and optionally `ANTHROPIC_MODEL`) in the Trigger.dev dashboard for the `prod` environment.
- **Web app:** deploy to Vercel (or any Next.js host). Set `TRIGGER_SECRET_KEY` to the **prod** secret key.

Don't deploy publicly until real auth replaces `src/lib/chat-access.ts`. Without it, anyone who can load the page can spend your Anthropic credits.

## Roadmap ideas

- Auth and saved conversations (e.g. Supabase), with a chat history sidebar
- Restore chats on reload (`resume` + transcript storage)
- Model picker and per-chat settings
- Tools: web search, file uploads, code execution
- Head Start for faster first replies ([docs](https://trigger.dev/docs/ai-chat/fast-starts))
