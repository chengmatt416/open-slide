import { moduleOffset } from '../packages/core/src/editing/module-edits';
import type { Env, SlideDeck } from './types.js';

export type PreviewOptions = {
  page: number;
  step?: number;
  region?: { x: number; y: number; width: number; height: number };
  scale?: number;
};

type Probe = {
  state: string;
  error?: string;
  total?: number;
  fontsPending?: boolean;
  elements: {
    loc: string;
    tag: string;
    text: string;
    x: number;
    y: number;
    w: number;
    h: number;
    font?: number;
    clipped?: [number, number];
    off?: string;
    broken?: boolean;
    hidden?: boolean;
  }[];
};

const CANVAS = { width: 1920, height: 1080 };

// Runs inside the page, so it must stay plain JavaScript: the Worker bundler
// would wrap a real function with helpers the browser does not have.
const PROBE = `() => {
  const root = document.querySelector('[data-osd-preview]');
  const out = { state: root ? root.getAttribute('data-osd-preview') : 'missing', elements: [] };
  const err = document.querySelector('[data-osd-preview-error]');
  if (err) out.error = err.textContent.slice(0, 1500);
  const total = root && root.getAttribute('data-osd-preview-total');
  if (total) out.total = Number(total);
  out.fontsPending = document.fonts && document.fonts.status !== 'loaded';
  const seen = new Set();
  for (const el of document.querySelectorAll('[data-slide-loc]')) {
    const loc = el.getAttribute('data-slide-loc');
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const hidden = r.width < 1 || r.height < 1 || cs.visibility === 'hidden' || Number(cs.opacity) === 0 || cs.display === 'none';
    const own = Array.from(el.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join(' ').trim();
    const text = (own || (el.children.length <= 3 ? el.innerText : '') || '').replace(/\\s+/g, ' ').trim();
    const item = { loc, tag: el.tagName.toLowerCase(), text: text.slice(0, 90), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
    if (hidden) item.hidden = true;
    if (own) item.font = Math.round(parseFloat(cs.fontSize));
    const clips = /(hidden|clip|auto|scroll)/.test(cs.overflow + cs.overflowX + cs.overflowY) || cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none';
    if (clips && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) && el.clientWidth > 0)
      item.clipped = [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight];
    if (!hidden) {
      const off = [];
      if (r.left < -1) off.push(Math.round(-r.left) + 'px past left');
      if (r.top < -1) off.push(Math.round(-r.top) + 'px past top');
      if (r.right > ${CANVAS.width} + 1) off.push(Math.round(r.right - ${CANVAS.width}) + 'px past right');
      if (r.bottom > ${CANVAS.height} + 1) off.push(Math.round(r.bottom - ${CANVAS.height}) + 'px past bottom');
      if (off.length) item.off = off.join(', ');
    }
    if (el.tagName === 'IMG' && el.complete && el.naturalWidth === 0) item.broken = true;
    const key = loc + '|' + item.x + ',' + item.y;
    if (seen.has(key)) continue;
    seen.add(key);
    out.elements.push(item);
    if (out.elements.length >= 400) break;
  }
  return out;
}`;

function script(input: Record<string, unknown>) {
  return `async ({ page, browser }) => {
  const input = ${JSON.stringify(input)};
  const logs = [];
  try {
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning' || m.type() === 'warn') logs.push(m.type() + ': ' + m.text().slice(0, 300)); });
    page.on('pageerror', (e) => logs.push('pageerror: ' + String(e && e.message || e).slice(0, 300)));
    page.on('requestfailed', (r) => { if (new URL(r.url()).origin === input.origin) logs.push('request failed: ' + r.url().slice(0, 200)); });
    if (/^[A-Za-z0-9_-]+$/.test(input.token)) {
      await page.setCookie({ name: 'os_session', value: input.token, url: input.origin, httpOnly: true, secure: input.origin.startsWith('https:'), sameSite: 'Lax' });
    } else {
      await page.setRequestInterception(true);
      page.on('request', (r) => {
        if (new URL(r.url()).origin !== input.origin) return r.continue();
        r.continue({ headers: { ...r.headers(), authorization: 'Bearer ' + input.token } });
      });
    }
    await page.setViewport({ width: ${CANVAS.width}, height: ${CANVAS.height}, deviceScaleFactor: input.scale });
    await page.goto(input.url, { waitUntil: 'networkidle2', timeout: 30000 });
    await page.waitForSelector('[data-osd-preview="ready"], [data-osd-preview="error"]', { timeout: 25000 }).catch(() => {});
    const probe = await page.evaluate(${PROBE});
    const shot = await page.screenshot({ type: 'jpeg', quality: 82, encoding: 'base64', clip: input.clip ? { ...input.clip, scale: 1 } : undefined });
    return { probe, shot, logs: logs.slice(0, 40) };
  } finally {
    await browser.close().catch(() => {});
  }
}`;
}

/** Maps an element's inspector location to the file and line an agent can open. */
export function sourceOf(deck: SlideDeck, loc: string) {
  const [lineRaw, column] = loc.split(':');
  const line = Number(lineRaw);
  if (!Number.isFinite(line)) return loc;
  if (deck.renderMode !== 'compiled') {
    const width = Math.max(2, String(deck.pages.length).length);
    return `pages/${String(line).padStart(width, '0')}.json (field ${column})`;
  }
  const entry = deck.bundle?.entry.replace(/^\.\//, '') ?? 'index.tsx';
  const block = Math.floor(line / 1_000_000) * 1_000_000;
  for (const file of Object.keys(deck.sources ?? {})) {
    if (moduleOffset(file, entry) === block) return `${file}:${line - block}:${column}`;
  }
  return `${entry}:${line}:${column}`;
}

export function describeProbe(deck: SlideDeck, probe: Probe, options: PreviewOptions, logs: string[]) {
  const lines: string[] = [];
  const total = probe.total ?? deck.pageCount ?? deck.pages.length;
  const state =
    probe.state === 'ready'
      ? 'rendered'
      : probe.state === 'error'
        ? 'FAILED TO RENDER'
        : `not settled (${probe.state})`;
  lines.push(
    `Page ${options.page} of ${total}${options.step !== undefined ? `, build step ${options.step}` : ''} · ${state} · canvas ${CANVAS.width}×${CANVAS.height}${options.region ? ` · zoomed to ${options.region.x},${options.region.y} ${options.region.width}×${options.region.height}` : ''}`,
  );
  if (probe.error) lines.push('', 'Render error:', probe.error);

  const visible = probe.elements.filter((e) => !e.hidden);
  const issues: string[] = [];
  for (const e of visible) {
    const where = sourceOf(deck, e.loc);
    const label = `<${e.tag}>${e.text ? ` "${e.text.slice(0, 48)}"` : ''} at ${where}`;
    if (e.clipped)
      issues.push(`clipped: ${label} hides ${e.clipped[0]}px across, ${e.clipped[1]}px down`);
    if (e.off) issues.push(`off canvas: ${label} sits ${e.off}`);
    if (e.broken) issues.push(`broken image: ${label}`);
    if (e.font !== undefined && e.font < 18)
      issues.push(`small text: ${label} is ${e.font}px (24px+ reads from the back of a room)`);
  }
  if (probe.fontsPending) issues.push('fonts were still loading when the frame was captured');
  lines.push('', issues.length ? `Issues (${issues.length}):` : 'Issues: none found');
  for (const issue of issues.slice(0, 30)) lines.push(`- ${issue}`);

  const ranked = [...visible].sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 45);
  ranked.sort((a, b) => a.y - b.y || a.x - b.x);
  if (ranked.length) {
    lines.push('', 'Elements (canvas px, top to bottom) → source:');
    for (const e of ranked)
      lines.push(
        `- ${sourceOf(deck, e.loc)} <${e.tag}> @${e.x},${e.y} ${e.w}×${e.h}${e.font ? ` ${e.font}px` : ''}${e.text ? ` "${e.text}"` : ''}`,
      );
  }
  const hidden = probe.elements.length - visible.length;
  if (hidden) lines.push(`(${hidden} element${hidden === 1 ? '' : 's'} hidden at this step)`);
  if (logs.length) lines.push('', 'Console:', ...logs.map((l) => `- ${l}`));
  return lines.join('\n');
}

export async function previewSlide(
  env: Env,
  origin: string,
  token: string,
  deck: SlideDeck,
  options: PreviewOptions,
) {
  const browser = env.BROWSER;
  if (!browser?.script)
    throw new Error(
      `Frame preview needs Cloudflare Browser Run: add "browser": { "binding": "BROWSER" } to wrangler.jsonc and redeploy. Until then, open ${origin}/s/${deck.id}/preview?p=${options.page} to look at the page.`,
    );
  const url = new URL(`/s/${encodeURIComponent(deck.id)}/preview`, origin);
  url.searchParams.set('p', String(options.page));
  if (options.step !== undefined) url.searchParams.set('step', String(options.step));
  const res = await browser.script(
    script({
      url: url.toString(),
      origin,
      token,
      scale: options.region ? 1 : (options.scale ?? 0.5),
      clip: options.region,
    }),
    { library: 'puppeteer', timeout: 60_000, keepAlive: 10_000 },
  );
  const body = (await res.json().catch(() => null)) as {
    success?: boolean;
    result?: { probe: Probe; shot: string; logs: string[] };
    errors?: { message?: string }[];
  } | null;
  if (!res.ok || !body?.success || !body.result) {
    const session = res.headers.get('cf-browser-session-id');
    if (session) await Promise.resolve(browser.closeSession?.(session)).catch(() => {});
    throw new Error(
      `Browser Run returned ${res.status}${body?.errors?.[0]?.message ? `: ${body.errors[0].message}` : ''}`,
    );
  }
  const { probe, shot, logs } = body.result;
  return {
    image: { type: 'image', data: shot, mimeType: 'image/jpeg' },
    text: describeProbe(deck, probe, options, logs ?? []),
  };
}
