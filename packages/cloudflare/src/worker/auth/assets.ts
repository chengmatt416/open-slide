export const AUTH_CSS = `
:root {
  color-scheme: light dark;
  --bg: oklch(0.99 0 0);
  --fg: oklch(0.145 0 0);
  --muted: oklch(0.5 0 0);
  --card: oklch(1 0 0);
  --border: oklch(0.92 0 0);
  --input: oklch(0.9 0 0);
  --primary: oklch(0.185 0 0);
  --primary-fg: oklch(0.985 0 0);
  --danger: oklch(0.58 0.22 27);
  --ring: oklch(0.7 0 0);
  --radius: 6px;
  font-family: "Geist Variable", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: oklch(0.175 0 0);
    --fg: oklch(0.93 0 0);
    --muted: oklch(0.68 0 0);
    --card: oklch(0.205 0 0);
    --border: oklch(1 0 0 / 0.1);
    --input: oklch(1 0 0 / 0.15);
    --primary: oklch(0.925 0 0);
    --primary-fg: oklch(0.17 0 0);
    --danger: oklch(0.66 0.2 25);
    --ring: oklch(0.55 0 0);
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100dvh;
  background: var(--bg);
  color: var(--fg);
  font-size: 14px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
main { width: 100%; max-width: 400px; margin: 0 auto; padding: 12vh 20px 48px; }
main.wide { max-width: 640px; padding-top: 48px; }
.brand { display: flex; align-items: center; gap: 8px; font-weight: 600; margin-bottom: 32px; }
.brand svg { width: 20px; height: 20px; }
h1 { font-size: 20px; font-weight: 600; letter-spacing: -0.01em; margin: 0 0 4px; text-wrap: balance; }
h2 { font-size: 14px; font-weight: 600; margin: 0 0 4px; }
p { margin: 0; }
a { color: inherit; text-underline-offset: 3px; text-decoration-color: color-mix(in oklch, currentColor 40%, transparent); }
a:hover { text-decoration-color: currentColor; }
.muted { color: var(--muted); }
.lead { margin-bottom: 24px; }
section { border-top: 1px solid var(--border); padding: 24px 0; }
section:first-of-type { border-top: 0; padding-top: 8px; }
section > p.muted { margin-bottom: 16px; }
form, .stack { display: grid; gap: 12px; }
label { display: grid; gap: 6px; font-weight: 500; }
input, select {
  font: inherit;
  color: inherit;
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--input);
  border-radius: var(--radius);
  background: transparent;
  width: 100%;
}
input:focus-visible, select:focus-visible, button:focus-visible, a:focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: 2px;
}
input[readonly] { color: var(--muted); }
button, .button {
  font: inherit;
  font-weight: 500;
  height: 36px;
  padding: 0 14px;
  border-radius: var(--radius);
  border: 1px solid transparent;
  background: var(--primary);
  color: var(--primary-fg);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-decoration: none;
  transition: opacity 150ms ease, transform 100ms ease;
  touch-action: manipulation;
}
button:active { transform: scale(0.98); }
button:disabled { opacity: 0.5; cursor: default; transform: none; }
button.secondary, .button.secondary { background: transparent; color: inherit; border-color: var(--input); }
button.danger { background: transparent; color: var(--danger); border-color: var(--input); }
button.small { height: 28px; padding: 0 10px; font-size: 13px; }
button svg { width: 16px; height: 16px; flex: none; }
@media (hover: hover) {
  button:hover:not(:disabled) { opacity: 0.88; }
  button.secondary:hover:not(:disabled), button.danger:hover:not(:disabled) { opacity: 1; background: color-mix(in oklch, var(--fg) 5%, transparent); }
}
.divider { display: flex; align-items: center; gap: 12px; color: var(--muted); font-size: 12px; margin: 4px 0; }
.divider::before, .divider::after { content: ""; flex: 1; height: 1px; background: var(--border); }
.error { color: var(--danger); min-height: 1.5em; }
.error:empty { min-height: 0; }
.notice { padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--card); }
.qr { display: grid; justify-items: center; gap: 12px; padding: 16px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--card); text-align: center; }
.qr svg { width: 200px; height: 200px; border-radius: 4px; }
.code { font-variant-numeric: tabular-nums; font-size: 24px; font-weight: 600; letter-spacing: 0.08em; }
.rows { display: grid; gap: 8px; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--card); }
.row > div { min-width: 0; }
.row .name { font-weight: 500; overflow-wrap: anywhere; }
.row .meta { color: var(--muted); font-size: 12px; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
.secret { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; overflow-wrap: anywhere; user-select: all; }
.inline { display: flex; gap: 8px; align-items: end; }
.inline > label { flex: 1; }
[hidden] { display: none !important; }
.spaced { margin-top: 12px; }
.actions.center { justify-content: center; }
code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`;

export const AUTH_JS = `
(() => {
  const page = document.body.dataset.page;
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));

  const toBuf = (s) => {
    const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
    return Uint8Array.from(b, (c) => c.charCodeAt(0)).buffer;
  };
  const toB64 = (buf) => {
    if (!buf) return undefined;
    let s = '';
    for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
    return btoa(s).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
  };

  async function api(path, body) {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
    return data;
  }

  const next = () => new URLSearchParams(location.search).get('next') || '/';
  const go = (url) => location.assign(url || next());
  const showError = (el, err) => {
    if (!el) return;
    el.textContent = err ? (err.name === 'NotAllowedError' ? 'The passkey request was cancelled.' : err.message) : '';
  };

  function credentialJSON(cred) {
    const r = cred.response;
    return {
      id: cred.id,
      type: cred.type,
      response: {
        clientDataJSON: toB64(r.clientDataJSON),
        attestationObject: toB64(r.attestationObject),
        authenticatorData: toB64(r.authenticatorData),
        signature: toB64(r.signature),
        userHandle: toB64(r.userHandle),
      },
    };
  }

  async function createPasskey(options) {
    const publicKey = {
      ...options,
      challenge: toBuf(options.challenge),
      user: { ...options.user, id: toBuf(options.user.id) },
      excludeCredentials: options.excludeCredentials.map((c) => ({ ...c, id: toBuf(c.id) })),
    };
    return credentialJSON(await navigator.credentials.create({ publicKey }));
  }

  async function getPasskey(options, extra) {
    const publicKey = { ...options, challenge: toBuf(options.challenge) };
    return credentialJSON(await navigator.credentials.get({ publicKey, ...extra }));
  }

  const passkeysSupported = !!window.PublicKeyCredential;
  if (!passkeysSupported) $$('[data-needs-passkey]').forEach((el) => { el.hidden = true; });

  async function busy(button, work) {
    const form = button.closest('form, .stack, section') || document;
    const error = $('.error', form);
    button.disabled = true;
    showError(error, null);
    try {
      await work();
    } catch (err) {
      showError(error, err);
    } finally {
      button.disabled = false;
    }
  }

  function formData(form) {
    return Object.fromEntries(new FormData(form).entries());
  }

  const dateFormat = new Intl.DateTimeFormat(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  $$('time[datetime]').forEach((el) => {
    el.textContent = dateFormat.format(new Date(el.getAttribute('datetime')));
  });

  const fillSetupToken = () => {
    const input = $('input[name=token]');
    if (page !== 'setup' || !input || !location.hash.startsWith('#token=')) return;
    input.value = decodeURIComponent(location.hash.slice(7));
    input.closest('label').hidden = true;
    history.replaceState(null, '', location.pathname + location.search);
  };
  fillSetupToken();
  window.addEventListener('hashchange', fillSetupToken);

  $$('form[data-api]').forEach((form) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const button = event.submitter || $('button[type=submit]', form);
      busy(button, async () => {
        const result = await api(form.dataset.api, { ...formData(form), ...extraFields() });
        if (form.dataset.then === 'reload') location.reload();
        else if (form.dataset.then === 'secret') showSecret(form, result);
        else go(result.next);
      });
    });
  });

  function extraFields() {
    const hash = location.hash.slice(1);
    const out = {};
    if (page === 'invite' && hash) out.token = hash;
    const n = new URLSearchParams(location.search).get('next');
    if (n) out.next = n;
    return out;
  }

  function showSecret(form, result) {
    const box = $('[data-secret-box]', form.parentElement);
    if (!box) return;
    $('.secret', box).textContent = result.secret || result.url;
    box.hidden = false;
    form.reset();
  }

  $$('button[data-post]').forEach((button) => {
    button.addEventListener('click', () => {
      if (button.dataset.confirm && !window.confirm(button.dataset.confirm)) return;
      busy(button, async () => {
        const result = await api(button.dataset.post, JSON.parse(button.dataset.body || '{}'));
        if (result.next) go(result.next);
        else location.reload();
      });
    });
  });

  $$('[data-copy]').forEach((button) => {
    button.addEventListener('click', async () => {
      const text = $('.secret', button.closest('[data-secret-box]')).textContent;
      await navigator.clipboard.writeText(text);
      button.textContent = 'Copied';
      setTimeout(() => { button.textContent = 'Copy'; }, 1500);
    });
  });

  let conditional = null;
  async function passkeyLogin(extra) {
    const { id, options } = await api('/__auth/passkey/login/options');
    const credential = await getPasskey(options, extra);
    const result = await api('/__auth/passkey/login/verify', { id, credential, next: next() });
    go(result.next);
  }
  const loginButton = $('[data-passkey-login]');
  if (loginButton && passkeysSupported) {
    loginButton.addEventListener('click', () => {
      conditional?.abort();
      busy(loginButton, () => passkeyLogin({}));
    });
    if (PublicKeyCredential.isConditionalMediationAvailable) {
      PublicKeyCredential.isConditionalMediationAvailable().then((ok) => {
        if (!ok) return;
        conditional = new AbortController();
        passkeyLogin({ mediation: 'conditional', signal: conditional.signal }).catch(() => {});
      });
    }
  }

  $$('[data-passkey-create]').forEach((button) => {
    button.addEventListener('click', () => {
      const form = button.closest('form');
      if (form && !form.reportValidity()) return;
      busy(button, async () => {
        const base = button.dataset.passkeyCreate;
        const fields = form ? { ...formData(form), ...extraFields() } : {};
        delete fields.password;
        const { id, options } = await api(base + '/options', fields);
        const credential = await createPasskey(options);
        const result = await api(base + '/verify', { ...fields, id, credential });
        if (result.next) go(result.next);
        else location.reload();
      });
    });
  });

  const poll = (fn, ms = 1500) => {
    let stopped = false;
    const tick = async () => {
      if (stopped) return;
      try {
        if (await fn()) return;
      } catch (err) {
        return;
      }
      setTimeout(tick, ms);
    };
    tick();
    return () => { stopped = true; };
  };

  const qrStart = $('[data-qr-start]');
  if (qrStart) {
    qrStart.addEventListener('click', () => {
      busy(qrStart, async () => {
        const panel = $('[data-qr-panel]');
        const link = await api('/__auth/qr/start');
        $('[data-qr]', panel).innerHTML = link.svg;
        $('[data-qr-code]', panel).textContent = link.code;
        $('[data-qr-status]', panel).textContent = 'Waiting for your phone…';
        panel.hidden = false;
        qrStart.hidden = true;
        poll(async () => {
          const r = await api('/__auth/qr/poll', { id: link.id, secret: link.secret, next: next() });
          if (r.status === 'approved') { go(r.next); return true; }
          if (r.status !== 'pending') {
            $('[data-qr-status]', panel).textContent = r.status === 'denied'
              ? 'The request was declined on your phone.'
              : 'The code expired. Start again.';
            qrStart.hidden = false;
            return true;
          }
          return false;
        });
      });
    });
  }

  const linkStart = $('[data-link-start]');
  if (linkStart) {
    linkStart.addEventListener('click', () => {
      busy(linkStart, async () => {
        const panel = $('[data-link-panel]');
        const link = await api('/__auth/link/start');
        $('[data-qr]', panel).innerHTML = link.svg;
        const anchor = $('[data-link-url]', panel);
        anchor.href = link.url;
        anchor.textContent = 'sign-in link';
        $('[data-link-status]', panel).textContent = 'Scan with your phone camera. The code works once, for 5 minutes.';
        panel.hidden = false;
        linkStart.hidden = true;
        poll(async () => {
          const r = await api('/__auth/link/status', { id: link.id });
          if (r.status === 'claimed') {
            $('[data-link-claim]', panel).hidden = false;
            $('[data-link-code]', panel).textContent = r.code;
            $('[data-link-agent]', panel).textContent = r.agent;
            $$('[data-link-decide]', panel).forEach((b) => {
              b.onclick = () => busy(b, async () => {
                await api('/__auth/link/approve', { id: link.id, approve: b.dataset.linkDecide === 'yes' });
                $('[data-link-claim]', panel).hidden = true;
                $('[data-link-status]', panel).textContent = b.dataset.linkDecide === 'yes'
                  ? 'Your phone is signed in.'
                  : 'Declined.';
              });
            });
            return true;
          }
          if (r.status !== 'waiting') {
            $('[data-link-status]', panel).textContent = 'The code expired.';
            linkStart.hidden = false;
            return true;
          }
          return false;
        });
      });
    });
  }

  if (page === 'invite') {
    const token = location.hash.slice(1);
    const form = $('form');
    api('/__auth/invite/info', { token })
      .then((invite) => {
        if (invite.email) {
          const email = $('input[name=email]', form);
          email.value = invite.email;
          email.readOnly = true;
        }
      })
      .catch((err) => {
        form.hidden = true;
        $('.lead').textContent = err.message;
      });
  }

  if (page === 'link') {
    const [id, secret] = location.hash.slice(1).split('.');
    history.replaceState(null, '', location.pathname);
    const status = $('[data-status]');
    api('/__auth/link/claim', { id, secret })
      .then((claim) => {
        $('[data-code]').textContent = claim.code;
        $('[data-claimed]').hidden = false;
        status.textContent = 'Confirm this code on your other device.';
        poll(async () => {
          const r = await api('/__auth/link/poll', { id, claim: claim.claim });
          if (r.status === 'approved') { go(r.next); return true; }
          if (r.status !== 'pending') {
            status.textContent = r.status === 'denied' ? 'The other device declined.' : 'The link expired.';
            $('[data-claimed]').hidden = true;
            return true;
          }
          return false;
        });
      })
      .catch((err) => { status.textContent = err.message; });
  }
})();
`;

export const LOGO_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></svg>';

export const PASSKEY_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="4"/><path d="M3 20a6 6 0 0 1 9.5-4.9"/><circle cx="17.5" cy="14.5" r="2.5"/><path d="M17.5 17v4M19 19.5h-1.5"/></svg>';

export const PHONE_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="2" width="12" height="20" rx="2"/><path d="M11 18h2"/></svg>';

export const ACCOUNT_JS = `
(() => {
  const toLogin = () =>
    location.assign('/__auth/login?next=' + encodeURIComponent(location.pathname + location.search));
  const check = () =>
    fetch('/__auth/me', { cache: 'no-store' }).then((res) => {
      if (res.status === 401) {
        toLogin();
        return null;
      }
      return res.ok ? res.json() : null;
    });
  const style = document.createElement('style');
  style.textContent = [
    '[data-osd-account]{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:5px;color:inherit;text-decoration:none;outline:none}',
    '[data-osd-account]:hover,[data-osd-account]:focus-visible{background:var(--muted)}',
    '[data-osd-account]:focus-visible{box-shadow:0 0 0 2px color-mix(in oklch,var(--ring) 30%,transparent)}',
    '[data-osd-account] span{display:grid;place-items:center;width:18px;height:18px;border-radius:999px;background:var(--foreground);color:var(--background);font:600 8px/1 system-ui,sans-serif;letter-spacing:.02em}',
  ].join('');
  document.head.appendChild(style);

  check().then((data) => {
    if (!data) return;
    const name = data.user.name || data.user.email;
    const link = document.createElement('a');
    link.href = '/__auth/account';
    link.title = name + ' · account';
    link.setAttribute('aria-label', 'Account: ' + name);
    link.dataset.osdAccount = '';
    const badge = document.createElement('span');
    badge.textContent = name
      .split(/\\s+/)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();
    link.appendChild(badge);
    const place = () => {
      const slot = document.querySelector('[data-osd-sidebar-actions]');
      if (slot && link.parentElement !== slot) slot.prepend(link);
    };
    place();
    new MutationObserver(place).observe(document.body, { childList: true, subtree: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check().catch(() => {});
  });
})();
`;
