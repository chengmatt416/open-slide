export type BrowserRendering = { accountId?: string; apiToken?: string };

export type ScreenshotRequest = {
  origin: string;
  slideId: string;
  page: number;
  step?: number;
  cookie: { name: string; value: string };
};

export const SCREENSHOT_SETUP =
  'Screenshots need Cloudflare Browser Rendering. Set the CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN secrets on this Worker (the token needs the "Browser Rendering - Edit" permission), then try again.';

export function previewUrl(
  req: Pick<ScreenshotRequest, 'origin' | 'slideId' | 'page' | 'step'>,
): string {
  const url = new URL(`/s/${encodeURIComponent(req.slideId)}/preview`, req.origin);
  url.searchParams.set('p', String(req.page));
  if (req.step !== undefined) url.searchParams.set('step', String(req.step));
  return url.toString();
}

/** Renders one page in a remote browser signed in with a short-lived, read-only session. */
export async function screenshot(
  browser: BrowserRendering,
  req: ScreenshotRequest,
  fetcher: typeof fetch = fetch,
): Promise<{ data: Uint8Array; mimeType: string }> {
  if (!browser.accountId || !browser.apiToken) throw new Error(SCREENSHOT_SETUP);
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(browser.accountId)}/browser-rendering/screenshot`;
  const res = await fetcher(endpoint, {
    method: 'POST',
    headers: { authorization: `Bearer ${browser.apiToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      url: previewUrl(req),
      cookies: [
        {
          name: req.cookie.name,
          value: req.cookie.value,
          url: req.origin,
          path: '/',
          secure: req.origin.startsWith('https:'),
          httpOnly: true,
          sameSite: 'Lax',
        },
      ],
      viewport: { width: 1600, height: 900 },
      gotoOptions: { waitUntil: 'networkidle0', timeout: 30_000 },
      waitForSelector: {
        selector: '[data-osd-preview="ready"], [data-osd-preview="error"]',
        timeout: 20_000,
      },
      screenshotOptions: { type: 'jpeg', quality: 85 },
    }),
  });
  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || !type.startsWith('image/')) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Browser Rendering failed (${res.status}): ${detail.slice(0, 300)}`);
  }
  return { data: new Uint8Array(await res.arrayBuffer()), mimeType: type.split(';')[0] };
}
