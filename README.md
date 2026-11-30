# Cosmic

A ChatGPT/Claude-style chat app built with Next.js, [Trigger.dev AI Chat](https://trigger.dev/docs/ai-chat/overview), Supabase Auth and Claude.

Each conversation runs as a durable Trigger.dev agent task. History lives server-side, and a chat keeps streaming through page refreshes, network drops and deploys.

## How it fits together

```
Browser (useChat + useTriggerChatTransport)
   │  1. server actions: createChat / startChatSession / mintChatAccessToken
   ▼
Next.js (src/app/actions.ts)  ── checks the Supabase user owns the chat, mints a session-scoped token
   │
   │  2. browser streams messages directly to/from Trigger.dev using that token
   ▼
Trigger.dev chat.agent (src/trigger/chat.ts) ──► Claude via @ai-sdk/anthropic
```

| Path                         | What it is                                                     |
| ---------------------------- | -------------------------------------------------------------- |
| `src/trigger/chat.ts`        | The chat agent: model, system prompt, thinking/effort settings |
| `src/app/actions.ts`         | Server actions the chat transport calls                        |
| `src/lib/auth.ts`            | Current Supabase user; `requireUserId` for server actions      |
| `src/lib/chat-access.ts`     | Chat ownership: chat ids are prefixed with a hash of the owner |
| `src/app/auth/`              | Sign-in/out server actions and the OAuth/magic-link callback   |
| `src/proxy.ts`               | Refreshes the Supabase session cookie on every request         |
| `src/components/chat.tsx`    | Chat UI: message list, composer, stop, new chat                |
| `src/components/message.tsx` | Renders a message (Markdown, collapsible thinking)             |
| `trigger.config.ts`          | Trigger.dev project config                                     |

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

3. Copy the env template to `.env.local` and fill in `TRIGGER_SECRET_KEY` (dashboard → API keys, Development environment), `ANTHROPIC_API_KEY`, and the Supabase project URL and publishable key. Both Next.js and the Trigger.dev dev worker read this file:

   ```bash
   cp .env.example .env.local
   ```

4. Set up Supabase Auth (see [Authentication](#authentication) below): add `http://localhost:3000/auth/callback` to the allowed redirect URLs and enable the GitHub provider.

5. Run the Trigger.dev worker in one terminal:

   ```bash
   npm run dev:trigger
   ```

6. Run the web app in another:

   ```bash
   npm run dev
   ```

7. Open http://localhost:3000, sign in, and send a message. You should see the reply stream in and a run appear in the Trigger.dev dashboard.

## Authentication

Sign-in uses [Supabase Auth](https://supabase.com/docs/guides/auth) with GitHub OAuth and email magic links. Signed-out visitors see a sign-in screen instead of the composer, and every chat server action re-checks the session: a signed-out call throws `UnauthorizedError`, and a call for a chat another user created throws `Not authorized for this chat`.

All Supabase calls happen on the server (server actions, the callback route and the proxy); there is no browser Supabase client. Identity comes from `supabase.auth.getClaims()`, which verifies the access token rather than trusting the cookie.

In the Supabase dashboard (Authentication):

- **URL Configuration:** set the Site URL to the production URL, and add each callback URL to Redirect URLs: `http://localhost:3000/auth/callback`, the production `https://<domain>/auth/callback`, and for Vercel previews `https://*-<team-slug>.vercel.app/auth/callback`.
- **Sign In / Providers → GitHub:** enable it with a [GitHub OAuth app](https://github.com/settings/developers) whose callback URL is `https://<project-ref>.supabase.co/auth/v1/callback`. Other providers work the same way: enable them, then add a button that calls `signInWithOAuth` with that provider (see `src/app/auth/actions.ts`).
- **Email:** magic links work out of the box, but Supabase's built-in mailer is heavily rate limited. Configure custom SMTP before launch.

The default magic-link email uses the PKCE flow, so the link must be opened in the browser that requested it. To make links work in any browser, change the Magic Link template to point at `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email`; the callback route handles both.

Chats aren't stored yet: a chat id is `<hash of user id>-<uuid>`, which is what ownership is checked against. Once chats are saved to a table, check ownership against that table instead.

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

| Piece   | Where                                                   | Needs                                                                                                                     | How it deploys                              |
| ------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Web app | Vercel project `cosmic-ac`                              | `TRIGGER_SECRET_KEY` = the **prod** key (`tr_prod_…`), `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Automatically on push to the default branch |
| Agent   | Trigger.dev project `proj_ejdmkdskqtwnufgpzhzj`, `prod` | `ANTHROPIC_API_KEY` (and optionally `ANTHROPIC_MODEL`)                                                                    | `npm run deploy:trigger` (manual)           |

- Set each variable in its own dashboard. Vercel only reads new variables on the next deployment, so redeploy after changing them. Trigger.dev variables apply to new runs, so start a **New chat** after changing them.
- Deploy the agent whenever `src/trigger/` changes. Pushing only redeploys the web app.
- The Vercel project uses Vercel Authentication for all deployments except custom domains, so `cosmic-ac.vercel.app` is only reachable by members of the Vercel team.

Before making it public (custom domain, or protection turned off), note that anyone can sign up: sign-in proves who someone is, not that they should be using your Anthropic credits. Either restrict sign-ups (Supabase → Authentication → Sign In / Providers → turn off "Allow new users to sign up", then invite users) or add a per-user usage cap first.

### Troubleshooting

- **`ApiClientMissingError` in Vercel logs:** `TRIGGER_SECRET_KEY` isn't set for that deployment. Set it and redeploy.
- **`Missing NEXT_PUBLIC_SUPABASE_URL…`:** the Supabase variables aren't set for that deployment. `NEXT_PUBLIC_` values are inlined at build time, so redeploy after setting them.
- **Sign-in returns to "That sign-in link is invalid or has expired":** the link was already used, expired, or (PKCE) was opened in a different browser. A redirect to the Site URL instead of `/auth/callback` means the callback URL isn't in Supabase's Redirect URLs.
- **No reply, and the run trace shows `invalid x-api-key`:** the agent's `ANTHROPIC_API_KEY` in Trigger.dev is wrong. A valid key starts with `sk-ant-` (from console.anthropic.com → API keys).
- Run traces are in the Trigger.dev dashboard, or via `npx trigger.dev@latest runs list --env prod` and the Trigger.dev MCP server's `get_run_details`.

## Roadmap ideas

- Saved conversations in Supabase, with a chat history sidebar
- Per-user daily message cap to bound Anthropic spend
- Restore chats on reload (`resume` + transcript storage)
- Model picker and per-chat settings
- Tools: web search, file uploads, code execution
- Head Start for faster first replies ([docs](https://trigger.dev/docs/ai-chat/fast-starts))
