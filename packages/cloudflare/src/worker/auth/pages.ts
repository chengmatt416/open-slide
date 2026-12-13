import { LOGO_SVG, PASSKEY_SVG, PHONE_SVG } from './assets.ts';
import type { DeviceLink, OAuthClient, Session, Token, User } from './store.ts';

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

const attr = (value: unknown) => esc(JSON.stringify(value));

export const PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";

export function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': PAGE_CSP,
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
    },
  });
}

function layout(opts: {
  title: string;
  page: string;
  workspace: string;
  body: string;
  wide?: boolean;
}) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(opts.title)} · ${esc(opts.workspace)}</title>
<link rel="stylesheet" href="/__auth/auth.css">
<script src="/__auth/auth.js" defer></script>
</head>
<body data-page="${esc(opts.page)}">
<main${opts.wide ? ' class="wide"' : ''}>
<div class="brand">${LOGO_SVG}<span>${esc(opts.workspace)}</span></div>
${opts.body}
</main>
</body>
</html>`;
}

const when = (ms: number | null) =>
  ms === null
    ? 'never'
    : `<time datetime="${new Date(ms).toISOString()}">${new Date(ms).toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })}</time>`;

export function loginPage(workspace: string, email = ''): string {
  return layout({
    title: 'Sign in',
    page: 'login',
    workspace,
    body: `
<h1>Sign in</h1>
<p class="muted lead">Use a passkey, your password, or a phone that’s already signed in.</p>
<div class="stack">
  <button type="button" data-passkey-login data-needs-passkey>${PASSKEY_SVG}Sign in with a passkey</button>
  <p class="error" role="alert"></p>
</div>
<div class="divider" data-needs-passkey>or</div>
<form data-api="/__auth/password/login">
  <label>Email<input name="email" type="email" autocomplete="username webauthn" required value="${esc(email)}"></label>
  <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
  <button type="submit" class="secondary">Sign in with password</button>
  <p class="error" role="alert"></p>
</form>
<div class="divider">or</div>
<div class="stack">
  <button type="button" class="secondary" data-qr-start>${PHONE_SVG}Sign in with your phone</button>
  <div class="qr" data-qr-panel hidden>
    <div data-qr></div>
    <p>Scan with a phone that’s signed in, then check it shows</p>
    <p class="code" data-qr-code></p>
    <p class="muted" data-qr-status aria-live="polite"></p>
  </div>
  <p class="error" role="alert"></p>
</div>`,
  });
}

export function setupPage(workspace: string, configured: boolean): string {
  const body = configured
    ? `
<h1>Set up ${esc(workspace)}</h1>
<p class="muted lead">Create the owner account. You’ll find the setup token in your deploy output.</p>
<form data-api="/__auth/setup/password">
  <label>Setup token<input name="token" autocomplete="off" required></label>
  <label>Your name<input name="name" autocomplete="name" required></label>
  <label>Email<input name="email" type="email" autocomplete="username" required></label>
  <label>Password<input name="password" type="password" autocomplete="new-password" minlength="10"></label>
  <button type="submit">Create account with password</button>
  <button type="button" class="secondary" data-passkey-create="/__auth/setup/passkey" data-needs-passkey>${PASSKEY_SVG}Create account with a passkey</button>
  <p class="error" role="alert"></p>
</form>`
    : `
<h1>Set up ${esc(workspace)}</h1>
<p class="muted lead">This workspace has no accounts yet. Set the <code>OPEN_SLIDE_SETUP_TOKEN</code> secret on the Worker, then open the setup link again.</p>`;
  return layout({ title: 'Set up', page: 'setup', workspace, body });
}

export function invitePage(workspace: string): string {
  return layout({
    title: 'Join',
    page: 'invite',
    workspace,
    body: `
<h1>Join ${esc(workspace)}</h1>
<p class="muted lead">Create your account to edit decks here.</p>
<form data-api="/__auth/invite/password">
  <label>Your name<input name="name" autocomplete="name" required></label>
  <label>Email<input name="email" type="email" autocomplete="username" required></label>
  <label>Password<input name="password" type="password" autocomplete="new-password" minlength="10"></label>
  <button type="submit">Create account with password</button>
  <button type="button" class="secondary" data-passkey-create="/__auth/invite/passkey" data-needs-passkey>${PASSKEY_SVG}Create account with a passkey</button>
  <p class="error" role="alert"></p>
</form>`,
  });
}

export function messagePage(
  workspace: string,
  title: string,
  message: string,
  status = 200,
): Response {
  return htmlResponse(
    layout({
      title,
      page: 'message',
      workspace,
      body: `<h1>${esc(title)}</h1><p class="muted lead">${esc(message)}</p><a class="button secondary" href="/">Go to the workspace</a>`,
    }),
    status,
  );
}

export function approvePage(workspace: string, link: DeviceLink, device: string): string {
  return layout({
    title: 'Approve sign-in',
    page: 'approve',
    workspace,
    body: `
<h1>Sign in on another device?</h1>
<p class="muted lead">${esc(device)} is asking to sign in as you. Approve only if it shows this code:</p>
<div class="stack">
  <p class="code">${esc(link.code)}</p>
  <div class="actions">
    <button type="button" data-post="/__auth/qr/approve" data-body="${attr({ id: link.id, approve: true })}">Approve</button>
    <button type="button" class="secondary" data-post="/__auth/qr/approve" data-body="${attr({ id: link.id, approve: false })}">Decline</button>
  </div>
  <p class="error" role="alert"></p>
</div>`,
  });
}

export function linkPage(workspace: string): string {
  return layout({
    title: 'Sign in',
    page: 'link',
    workspace,
    body: `
<h1>Sign in on this device</h1>
<p class="muted lead" data-status aria-live="polite">Connecting…</p>
<div class="stack" data-claimed hidden>
  <p class="code" data-code></p>
</div>`,
  });
}

export function consentPage(
  workspace: string,
  client: OAuthClient,
  user: User,
  request: string,
): string {
  const host = (() => {
    try {
      return new URL(client.redirectUris[0]).host || client.redirectUris[0];
    } catch {
      return client.redirectUris[0];
    }
  })();
  return layout({
    title: 'Connect an app',
    page: 'consent',
    workspace,
    body: `
<h1>Connect ${esc(client.name)}?</h1>
<p class="muted lead">${esc(client.name)} (${esc(host)}) will be able to read and edit every deck, theme and asset in ${esc(workspace)} as ${esc(user.email)}, until you disconnect it from your account page.</p>
<div class="stack">
  <div class="actions">
    <button type="button" data-post="/oauth/authorize" data-body="${attr({ request, approve: true })}">Allow</button>
    <button type="button" class="secondary" data-post="/oauth/authorize" data-body="${attr({ request, approve: false })}">Cancel</button>
  </div>
  <p class="error" role="alert"></p>
</div>`,
  });
}

export type AccountData = {
  user: User;
  session: Session;
  passkeys: { id: string; name: string; createdAt: number; lastUsedAt: number | null }[];
  sessions: Session[];
  tokens: Token[];
  apps: { clientId: string; name: string; lastUsedAt: number | null }[];
  members: User[] | null;
  invites: { id: string; email: string | null; role: string; expiresAt: number }[];
  describe: (agent: string) => string;
};

function rows(items: string[], empty: string): string {
  return items.length
    ? `<div class="rows">${items.join('')}</div>`
    : `<p class="muted">${esc(empty)}</p>`;
}

function postButton(
  label: string,
  path: string,
  body: unknown,
  opts: { confirm?: string; kind?: string } = {},
) {
  return `<button type="button" class="small ${opts.kind ?? 'secondary'}" data-post="${esc(path)}" data-body="${attr(body)}"${
    opts.confirm ? ` data-confirm="${esc(opts.confirm)}"` : ''
  }>${esc(label)}</button>`;
}

export function accountPage(workspace: string, data: AccountData): string {
  const { user } = data;
  const passkeys = data.passkeys.map(
    (p) =>
      `<div class="row"><div><p class="name">${esc(p.name)}</p><p class="meta">Added ${when(p.createdAt)} · last used ${when(p.lastUsedAt)}</p></div>${postButton('Remove', '/__auth/passkey/remove', { id: p.id }, { kind: 'danger', confirm: `Remove the passkey “${p.name}”?` })}</div>`,
  );
  const sessions = data.sessions.map(
    (s) =>
      `<div class="row"><div><p class="name">${esc(data.describe(s.agent))}${s.id === data.session.id ? ' · this device' : ''}</p><p class="meta">Signed in ${when(s.createdAt)} with ${esc(s.method)} · active ${when(s.lastSeenAt)}</p></div>${
        s.id === data.session.id
          ? ''
          : postButton('Sign out', '/__auth/sessions/revoke', { id: s.id })
      }</div>`,
  );
  const tokens = data.tokens.map(
    (t) =>
      `<div class="row"><div><p class="name">${esc(t.name)}</p><p class="meta">Created ${when(t.createdAt)} · last used ${when(t.lastUsedAt)}</p></div>${postButton('Revoke', '/__auth/tokens/revoke', { id: t.id }, { kind: 'danger', confirm: `Revoke “${t.name}”? Anything using it stops working.` })}</div>`,
  );
  const apps = data.apps.map(
    (a) =>
      `<div class="row"><div><p class="name">${esc(a.name)}</p><p class="meta">Last used ${when(a.lastUsedAt)}</p></div>${postButton('Disconnect', '/__auth/apps/revoke', { clientId: a.clientId }, { kind: 'danger' })}</div>`,
  );

  const membersSection = data.members
    ? `
<section>
  <h2>Members</h2>
  <p class="muted">Members can edit every deck. Decks are code, so invite only people you’d trust with your browser.</p>
  ${rows(
    data.members.map(
      (m) =>
        `<div class="row"><div><p class="name">${esc(m.name)} · ${esc(m.email)}</p><p class="meta">${m.role === 'owner' ? 'Owner' : 'Editor'}${m.id === user.id ? ' · you' : ''}</p></div>${
          m.id === user.id
            ? ''
            : `<div class="actions">${postButton(m.role === 'owner' ? 'Make editor' : 'Make owner', '/__auth/members/role', { userId: m.id, role: m.role === 'owner' ? 'editor' : 'owner' })}${postButton('Remove', '/__auth/members/remove', { userId: m.id }, { kind: 'danger', confirm: `Remove ${m.email}? They are signed out everywhere.` })}</div>`
        }</div>`,
    ),
    '',
  )}
  ${rows(
    data.invites.map(
      (i) =>
        `<div class="row"><div><p class="name">Invite${i.email ? ` for ${esc(i.email)}` : ''}</p><p class="meta">${i.role === 'owner' ? 'Owner' : 'Editor'} · expires ${when(i.expiresAt)}</p></div>${postButton('Cancel', '/__auth/members/invites/revoke', { id: i.id })}</div>`,
    ),
    '',
  )}
  <form data-api="/__auth/members/invite" data-then="secret">
    <div class="inline">
      <label>Email (optional)<input name="email" type="email" autocomplete="off"></label>
      <label>Role<select name="role"><option value="editor">Editor</option><option value="owner">Owner</option></select></label>
      <button type="submit">Create invite link</button>
    </div>
    <p class="error" role="alert"></p>
  </form>
  <div class="notice stack" data-secret-box hidden>
    <p>Send this link to the person you’re inviting. It works once, for 7 days.</p>
    <p class="secret"></p>
    <div class="actions"><button type="button" class="small secondary" data-copy>Copy</button></div>
  </div>
</section>`
    : '';

  return layout({
    title: 'Account',
    page: 'account',
    workspace,
    wide: true,
    body: `
<h1>${esc(user.name)}</h1>
<p class="muted lead">${esc(user.email)} · ${user.role === 'owner' ? 'Owner' : 'Editor'} · <a href="/">Back to decks</a></p>

<section>
  <h2>Passkeys</h2>
  <p class="muted">Sign in with your fingerprint, face or device PIN instead of a password.</p>
  ${rows(passkeys, 'No passkeys yet.')}
  <div class="stack spaced">
    <div class="actions"><button type="button" class="secondary" data-passkey-create="/__auth/passkey/add" data-needs-passkey>${PASSKEY_SVG}Add a passkey</button></div>
    <p class="error" role="alert"></p>
  </div>
</section>

<section>
  <h2>Password</h2>
  <p class="muted">${user.hasPassword ? 'Change the password you sign in with.' : 'You sign in with passkeys only. Add a password as a fallback.'}</p>
  <form data-api="/__auth/password/set" data-then="reload">
    ${user.hasPassword ? '<label>Current password<input name="current" type="password" autocomplete="current-password" required></label>' : ''}
    <label>New password<input name="password" type="password" autocomplete="new-password" minlength="10" required></label>
    <div class="actions"><button type="submit">${user.hasPassword ? 'Change password' : 'Add password'}</button></div>
    <p class="error" role="alert"></p>
  </form>
</section>

<section>
  <h2>Sign in on your phone</h2>
  <p class="muted">Show a QR code, scan it with your phone, then confirm the code it shows.</p>
  <div class="stack">
    <div class="actions"><button type="button" class="secondary" data-link-start>${PHONE_SVG}Show QR code</button></div>
    <div class="qr" data-link-panel hidden>
      <div data-qr></div>
      <p class="muted" data-link-status aria-live="polite"></p>
      <p class="muted">No camera? Open this link on the phone: <a data-link-url href="#"></a></p>
      <div class="stack" data-link-claim hidden>
        <p><span data-link-agent></span> wants to sign in. Approve if it shows</p>
        <p class="code" data-link-code></p>
        <div class="actions center">
          <button type="button" data-link-decide="yes">Approve</button>
          <button type="button" class="secondary" data-link-decide="no">Decline</button>
        </div>
      </div>
    </div>
    <p class="error" role="alert"></p>
  </div>
</section>

<section>
  <h2>Connected apps</h2>
  <p class="muted">Chat apps and agents you’ve allowed to edit through MCP at <code>/mcp</code>.</p>
  ${rows(apps, 'No apps connected.')}
</section>

<section>
  <h2>Access tokens</h2>
  <p class="muted">For the command line, or MCP clients that ask for a token instead of signing in.</p>
  ${rows(tokens, 'No tokens.')}
  <form data-api="/__auth/tokens/create" data-then="secret" class="spaced">
    <div class="inline">
      <label>Name<input name="name" placeholder="Laptop CLI" required maxlength="80"></label>
      <button type="submit">Create token</button>
    </div>
    <p class="error" role="alert"></p>
  </form>
  <div class="notice stack" data-secret-box hidden>
    <p>Copy the token now; it won’t be shown again.</p>
    <p class="secret"></p>
    <div class="actions"><button type="button" class="small secondary" data-copy>Copy</button></div>
  </div>
</section>

<section>
  <h2>Devices</h2>
  ${rows(sessions, 'No other devices.')}
</section>
${membersSection}
<section>
  <div class="stack">
    <div class="actions">${postButton('Sign out', '/__auth/logout', {})}</div>
    <p class="error" role="alert"></p>
  </div>
</section>`,
  });
}
