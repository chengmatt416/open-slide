# open-slide — hosted edition

A fork of [open-slide](https://github.com/open-slide/open-slide) that runs as a **hosted, multi-user web app on Cloudflare Workers**. Anyone with an account can create, edit and present decks in the browser or on a phone, and AI agents can build and edit the same decks through a built-in MCP server.

Upstream open-slide is a local framework: your coding agent writes React slides into a repo and you present them from a dev server. This edition keeps that runtime and adds the pieces you need to run it as a service.

## What this edition adds

| Area | What you get |
| --- | --- |
| **Deck composer** | New decks start from a use case instead of a template: pick one of 14 storylines (pitch, lesson, postmortem…), a look, a motion style and a length, and the composer builds designed, animated slides. |
| **Linked Markdown outline** | Every composed deck keeps an outline (press **L** in the editor). Edit the outline and only the changed slides are rebuilt, keeping their styling; text typed on a slide flows back into the outline. |
| **Write it for me** | Optional AI drafting: write a short brief and an [OpenRouter](https://openrouter.ai) model drafts the outline for you to review. Off unless you add a key. |
| **Phone editor** | A touch editor for phones: tap to select and type, insert and format panels, a page strip, swipe between pages and autosave. On phones the composer goes straight to the outline. |
| **Live presenting** | Phone remote with speaker notes, audience Q&A you can run from the remote, a QR code for the audience page, laser pointer and spotlight. |
| **Motion** | A motion wizard that animates a page or a whole deck in one of eight styles, element animations, and PowerPoint export of animations and transitions (including Morph). |
| **Import** | Bring in PDF, PPTX and ZIP files (including whole open-slide projects). |
| **Accounts** | Single sign-on with any OAuth 2 / OpenID Connect provider, or email and password with activation codes. Decks belong to their owner and can be shared by link. |
| **MCP server for agents** | 70+ tools at `/mcp`: create and compose decks, read and edit a deck's files like code, preview rendered frames, manage notes, comments, themes, folders and exports. |

## How it fits together

```
apps/demo        The web app (open-slide's viewer, editor and presenter), built to static files
worker/          The Cloudflare Worker: API, sign-in, storage, live sessions and the MCP server
packages/core    The open-slide runtime, editor UI, composer and export (npm: @open-slide/core)
packages/cli     The `npx @open-slide/cli init` scaffolder from upstream
bin/             open-slide-mcp.js, a stdio bridge for agents that can't speak HTTP MCP
```

The Worker serves the built app from `apps/demo/dist` and handles everything under `/api`, `/__*`, `/auth`, `/oauth` and `/mcp`. Decks, users and sessions live in **Workers KV**, live presenting runs in a **Durable Object**, and frame previews for agents use **Browser Run**.

## Run it locally

Requirements: Node 20.19+ or 22.12+, pnpm 10.

```bash
pnpm install
pnpm dev:demo            # http://localhost:5173
```

The dev server signs you in as a local admin, so you can start editing right away. To sign in through a deployed copy instead, point it at your Worker:

```bash
OPEN_SLIDE_AUTH_ORIGIN=https://<your-worker>.workers.dev pnpm dev:demo
```

To run the Worker itself locally (KV, Durable Objects and sign-in included):

```bash
pnpm --filter @open-slide/core build
pnpm --filter demo build
wrangler dev
```

Put local-only settings in a `.dev.vars` file next to `wrangler.jsonc` (it's git-ignored), for example `ADMIN_EMAIL=you@example.com` and `ADMIN_PASSWORD=…`.

## Deploy to Cloudflare

1. **Create the KV namespace** and put its ID in `wrangler.jsonc` under `kv_namespaces`:

   ```bash
   wrangler kv namespace create OPENSLIDE_KV
   ```

2. **Turn on Browser Run** for your account if you want agents to preview frames (used by the `preview_slide` tool). Without it everything else still works.

3. **Add your settings** (see the table below). Secrets are set with Wrangler, which prompts for each value:

   ```bash
   wrangler secret put ADMIN_EMAIL
   wrangler secret put ADMIN_PASSWORD
   ```

   To set several at once, put them in a JSON file **outside the repo** and run `wrangler secret bulk path/to/file.json`, then delete the file.

4. **Build and deploy:**

   ```bash
   pnpm --filter @open-slide/core build
   pnpm --filter demo build
   wrangler deploy
   ```

`wrangler rollback` returns to the previous version if something goes wrong.

## Settings

Everything specific to your deployment is a Worker setting, never code. Set secrets with `wrangler secret put NAME`; plain settings can go in `vars` in `wrangler.jsonc`.

| Setting | Kind | Needed for | What it does |
| --- | --- | --- | --- |
| `ADMIN_EMAIL` | secret | all | The admin account. With password sign-in it's created on first start; with single sign-on, this email gets the admin role. |
| `ADMIN_PASSWORD` | secret | password sign-in | The admin's first password. Only used to create the account. |
| `SUPPORT_EMAIL` | secret or var | optional | Shown on the sign-in screen as the person to contact for access. |
| `SSO_CLIENT_ID` | secret | single sign-on | OAuth client ID from your identity provider. |
| `SSO_CLIENT_SECRET` | secret | single sign-on | OAuth client secret. |
| `SSO_AUTHORIZE_URL` | secret or var | single sign-on | The provider's authorization endpoint. |
| `SSO_TOKEN_URL` | secret or var | single sign-on | The provider's token endpoint. |
| `SSO_USERINFO_URL` | secret or var | single sign-on | The provider's userinfo endpoint (must return `email`). |
| `SSO_NAME` | var | optional | Button label, as in "Sign in with Acme SSO". Defaults to `SSO`. |
| `SSO_SCOPE` | var | optional | Defaults to `openid profile email offline_access`. |
| `SSO_REDIRECT_URI` | var | optional | Defaults to `https://<your-site>/auth/sso/callback`. Set it if your provider only allows one address and you serve the app on several. |
| `OPENROUTER_API_KEY` | secret | Write it for me | Turns on AI outline drafting. Without it the button is hidden. |
| `OPENROUTER_MODEL` | var | optional | Model for drafting. Defaults to `z-ai/glm-5.3-flash`. |
| `COMPOSE_AI_DAILY_LIMIT` | var | optional | Drafts per user per day. Defaults to `30`. |

### Sign-in modes

- **Single sign-on** turns on when `SSO_CLIENT_ID`, `SSO_CLIENT_SECRET` and the three endpoint URLs are all set. Password sign-in and registration are then off, and accounts are created on first sign-in. Register `https://<your-site>/auth/sso/callback` as the redirect address with your provider.
- **Email and password** is used otherwise. The admin signs in with `ADMIN_EMAIL` / `ADMIN_PASSWORD` and issues activation codes from the account menu; new people create an account with a code. Ten wrong passwords lock an email for 15 minutes.

After sign-in, people are only ever returned to this site, so a crafted link can't send a session token elsewhere.

## Connect an AI agent

The Worker is an MCP server with OAuth at `https://<your-worker>/mcp`. Add that address to any MCP client (Claude, Cursor, …) and approve access in the browser. For clients that only run local commands, use the stdio bridge with a token from the account menu:

```bash
OPENSLIDE_URL=https://<your-worker>.workers.dev OPENSLIDE_TOKEN=<token> node bin/open-slide-mcp.js
```

Useful tools to start with:

- `list_storylines` and `compose_presentation`: build a designed deck from a use case, theme, motion style and Markdown outline.
- `get_outline` and `update_outline`: rewrite slides from the outline while keeping their styling.
- `list_slide_files`, `read_slide_file`, `edit_slide_file`, `grep_slide_files`, `undo_slide_edit`: work on a deck's source like code.
- `preview_slide`: render a page to an image to check the result.
- `get_skill_guide`: the authoring guides (canvas rules, motion, themes) for agents writing custom pages.

## Outline format

The composer and `compose_presentation` read the same Markdown. One slide per `# Title`, or separate slides with `---`.

```markdown
# Q3 product launch
Shipping the composer to every team

# Why now
- Teams spend hours on layout
- Most decks reuse five shapes
- Agents can now write the content

# Results
42% — faster first drafts
3.1× — more decks shared

# Roadmap
- Q1: Ship — composer
- Q2: Learn — outline sync
- Q3: Scale — teams

> The best deck is the one you finish.
— A tired product manager

Notes: Pause here for questions.
```

A plain line under a title is the subtitle, `- item` lines are points, `Name: description` points become cards, `## Heading` groups become columns, lines that start with a number become big stats, `Q1:` or `Step 1:` points become a timeline, a fenced code block becomes a code slide and `Notes:` holds speaker notes. **Formatting help** in the editor shows the full list.

## Development

```bash
pnpm dev:demo     # the app against local packages/core
pnpm test         # unit tests (vitest), including the Worker
pnpm typecheck    # TypeScript across the workspace
pnpm check        # Biome format and lint
pnpm test:e2e     # Playwright end-to-end tests for packages/core
```

Changes to `packages/core` or `packages/cli` need a changeset (`pnpm changeset`). See [CONTRIBUTING.md](./CONTRIBUTING.md) and [AGENTS.md](./AGENTS.md).

## Credits and license

Built on [open-slide](https://github.com/open-slide/open-slide) by Yiwei Ho and contributors, released under the [MIT License](./LICENSE). This edition is released under the same license.
