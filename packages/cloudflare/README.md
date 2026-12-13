# @open-slide/cloudflare

Host an open-slide workspace on Cloudflare Workers. Your team edits decks in the browser, signs in with passkeys, passwords or a phone, and connects chat apps such as Claude over MCP to write and change slides.

One Worker serves the editor. One Durable Object holds the workspace's files, history and accounts in SQLite, and each live session runs in its own. Nothing else is needed: no database, bucket or KV namespace.

## Set up

In an open-slide project:

```bash
npm install -D @open-slide/cloudflare wrangler
npx open-slide-cloudflare init
```

`init` writes `wrangler.jsonc` and a `.dev.vars` file with a local setup token, and adds `.dev.vars`, `.wrangler/` and `dist/` to `.gitignore`.

Try it locally:

```bash
npx open-slide-cloudflare dev
```

Open the setup link from `.dev.vars` (`http://localhost:8787/__auth/setup#token=<OPEN_SLIDE_SETUP_TOKEN>`) to create the owner account.

Deploy:

```bash
npx open-slide-cloudflare deploy
```

The first deploy stores a new setup token as a Worker secret and prints the link to create the owner account. The link stops working once the owner exists.

The decks, themes and assets in your project seed a new workspace on its first request. After that the workspace keeps its own files: deploys update the editor, not the decks. Use `push` and `pull` to move files.

## Signing in

- **Passkeys**: Touch ID, Face ID, Windows Hello, a phone or a security key.
- **Email and password**: at least 10 characters, hashed with PBKDF2.
- **Phone QR**: on a computer, choose *Sign in with your phone* and scan the code with a phone that's signed in. Both screens show the same 6-digit code; approve on the phone.
- **Sign in a phone**: on the account page, *Show QR code* and scan it with the phone. Confirm the code it shows.

The owner invites members from the account page. Members are editors or owners. Everyone can see their devices, passkeys, access tokens and connected apps on the account page, and sign any of them out.

## Connecting a chat app (MCP)

The workspace is an MCP server at `https://<your worker>/mcp`. Add it as a custom connector in Claude (or any client that supports remote MCP servers with OAuth). The client opens a consent page; approve it, and the app can work on your decks.

The tools give an agent what a coding agent has on your computer: read, write and edit files, glob and grep, list decks, see which deck and page you have open, check that a deck compiles, look at file history and restore earlier versions, import images, duplicate or delete decks, read and resolve comments, and screenshot a page. Changes appear in open editors as they happen.

For a client without OAuth, create an access token on the account page and send it as `Authorization: Bearer <token>`.

### Screenshots

The `screenshot` tool uses [Browser Rendering](https://developers.cloudflare.com/browser-rendering/). To turn it on, create an API token with the *Browser Rendering - Edit* permission and add two secrets:

```bash
npx wrangler secret put CLOUDFLARE_ACCOUNT_ID
npx wrangler secret put CLOUDFLARE_API_TOKEN
```

## Live sessions

Start a session from the presenter view. Everyone with the audience link or QR code can follow the slides, ask and upvote questions, and speakers can drive the deck from their phones. The audience doesn't need an account; the link is the invitation, and it stops working when you end the session or after 12 hours.

Projects set up before live sessions existed need the `LIVE` binding; `init` prints what to add.

## Moving files

```bash
export OPEN_SLIDE_TOKEN=osp_...   # from the account page
npx open-slide-cloudflare pull --url https://<your worker>
npx open-slide-cloudflare push --url https://<your worker>
```

Both only transfer files that differ. Add `--delete` to also remove files that exist on one side only.

## Settings

| Name | Kind | |
| --- | --- | --- |
| `OPEN_SLIDE_SETUP_TOKEN` | secret | Required to create the owner account. Set by `deploy`. |
| `OPEN_SLIDE_NAME` | var | The workspace name on sign-in pages. |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | secrets | Optional, for screenshots. |

## Security

Decks are code. Anyone who can edit a deck, including a connected chat app, can run JavaScript in the browser of everyone who opens it. Invite only people you trust, and connect only apps you trust.

Uploaded files are served with a sandboxing Content-Security-Policy. Sign-in pages accept only same-origin JSON requests, and sign-in attempts are rate limited.

## Limits

- Decks can import React, `@open-slide/core`, files in their own folder and shared `assets/`. Other npm packages are not available on Workers.
- There is no local coding agent on Workers; connect a chat app over MCP instead.
- A file can be up to 25 MB.
