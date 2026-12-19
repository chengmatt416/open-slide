import { expect, test } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { buildPptxFiles } from '../../src/app/lib/pptx/ooxml.ts';
import { editorCanvas } from './helpers.ts';

const stubTabCapture = (allow: boolean) => {
  const share = async () => {
    if (!allow) throw new DOMException('Permission denied', 'NotAllowedError');
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const paint = canvas.getContext('2d');
    const draw = () => {
      if (!paint) return;
      paint.fillStyle = '#0a7';
      paint.fillRect(0, 0, 1280, 720);
      requestAnimationFrame(draw);
    };
    draw();
    const stream = canvas.captureStream(15);
    const [track] = stream.getVideoTracks() as unknown as Record<string, unknown>[];
    track.getSettings = () => ({ displaySurface: 'browser' });
    track.cropTo = async () => {};
    return stream;
  };
  navigator.mediaDevices.getDisplayMedia = share;
  Object.defineProperty(window, 'CropTarget', {
    value: { fromElement: async () => ({}) },
    configurable: true,
  });
};

test.beforeEach(async ({ context }) => {
  await context.route('**/api/auth/me', (route) =>
    route.fulfill({ json: { user: { email: 'presenter@example.com', role: 'user' } } }),
  );
  await context.addInitScript(stubTabCapture, true);
});

test('without tab sharing the host explains why and phones show nothing', async ({
  page,
  context,
  browser,
}) => {
  await context.addInitScript(stubTabCapture, false);
  await page.goto('/s/alpha');
  await page.getByRole('button', { name: 'Present options' }).click();
  const popup = context.waitForEvent('page');
  await page.getByText('Live Q&A & remotes').click();
  const host = await popup;
  await host.getByRole('button', { name: 'Start session' }).click();
  const panel = host.locator('[data-live-panel]');
  const url = await panel.getByRole('textbox', { name: 'Audience' }).inputValue();
  await expect(panel.getByRole('alert')).toContainText("Phones can't see your slides yet");
  await expect(panel.getByRole('alert')).toContainText('in the presentation window');
  await expect(panel.getByRole('button', { name: 'Go to the presentation window' })).toBeVisible();
  await page.getByRole('button', { name: 'Share this tab' }).click();
  await expect(panel.getByRole('alert')).toContainText("Tab sharing wasn't allowed");
  await expect(page.getByRole('button', { name: 'Share this tab' })).toBeVisible();
  const viewer = await browser.newPage({ viewport: { width: 375, height: 812 } });
  try {
    await viewer.goto(url);
    await expect(viewer.getByText('Waiting for the slide…')).toBeVisible();
    await expect(viewer.getByRole('img')).toHaveCount(0);
  } finally {
    await viewer.close();
  }
});

test('a presenter shares only the audience QR, moderates questions and accepts a mobile remote', async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(60000);
  await page.goto('/s/alpha');
  await page.getByRole('button', { name: 'Present options' }).click();
  const popup = context.waitForEvent('page');
  await page.getByText('Live Q&A & remotes').click();
  const host = await popup;
  await host.getByRole('button', { name: 'Start session' }).click();
  const panel = host.locator('[data-live-panel]');
  const url = await panel.getByRole('textbox', { name: 'Audience' }).inputValue();
  expect(url).not.toContain('#');
  await page.getByRole('button', { name: 'Share this tab' }).click();
  await expect(panel.getByText('Streaming your real slide frames')).toBeVisible();
  await panel.getByText('Show audience QR on screen').click();
  await expect(page.getByText('Scan to join')).toBeVisible();
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const viewer = await browser.newPage({ viewport: { width: 375, height: 812 } });
  try {
    await viewer.goto(url);
    await expect(viewer.getByRole('img')).toBeVisible();
    await viewer.getByPlaceholder('What would you like to ask?').fill('Where is the demo?');
    await viewer.getByRole('button', { name: 'Ask', exact: true }).click();
    await viewer.getByRole('button', { name: 'Upvote' }).click();
    await panel.getByRole('button', { name: 'Q&A 1' }).click();
    await expect(panel.getByText('Where is the demo?')).toBeVisible();
    await panel.getByText('Mark answered').click();
    await expect(viewer.getByText('Answered')).toBeVisible();
    await panel.getByRole('button', { name: 'Remotes' }).click();
    await panel.getByPlaceholder('Presenter name').fill('Ada');
    await panel.getByRole('button', { name: 'Add', exact: true }).click();
    const remote = await panel.getByRole('textbox', { name: 'Ada' }).inputValue();
    expect(remote).toContain('#key=');
    await phone.goto(remote);
    await expect(phone.getByRole('img')).toBeVisible();
    const note = phone.getByPlaceholder(/Private to this presenter/);
    await note.fill('Personal introduction');
    await phone.getByRole('button', { name: /Next slide/ }).click();
    await expect(page).toHaveURL(/p=2/);
    await expect(viewer.getByText('2 / 3')).toBeVisible();
    await expect(note).toHaveValue('');
    await phone.getByRole('button', { name: /Previous slide/ }).click();
    await expect(note).toHaveValue('Personal introduction');
    await expect(viewer.getByText('Personal introduction')).toHaveCount(0);
    await panel.locator('label', { hasText: 'Slides only' }).click();
    await expect(viewer.getByRole('textbox')).toHaveCount(0);
    await panel.locator('label', { hasText: /^Q&A$/ }).click();
    await expect(viewer.getByRole('img')).toHaveCount(0);
    await expect(phone.getByRole('img')).toBeVisible();
    await panel.getByRole('button', { name: 'End session' }).click();
    await panel.getByRole('button', { name: 'Click again to end' }).click();
    await expect(viewer.getByText(/session has ended/)).toBeVisible();
    await expect(phone.getByText(/session has ended/)).toBeVisible();
    await expect(page.getByText('Scan to join')).toHaveCount(0);
  } finally {
    await phone.close();
    await viewer.close();
  }
});

test('speakers set in the editor, a question on the presenting screen and a phone laser', async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(60000);
  await page.goto('/s/alpha');
  const drawer = page.locator('[data-speakers-drawer]');
  await drawer.getByRole('button', { name: /^Speakers/ }).click();
  await drawer.getByLabel('New speaker name').fill('Ada');
  await drawer.getByRole('button', { name: 'Add', exact: true }).click();
  for (let i = 0; i < 6; i++) await drawer.getByRole('button', { name: 'Raise priority' }).click();
  await drawer.getByRole('button', { name: 'Private notes: Ada' }).click();
  await drawer.getByPlaceholder('Only Ada sees this on their phone.').fill('Welcome from Ada');
  await drawer.getByLabel('New speaker name').fill('Bob');
  await drawer.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(drawer.getByText('Shared', { exact: true })).toBeVisible();
  await expect(drawer.getByText('Saved', { exact: true })).toBeVisible();
  await page.reload();
  await expect(drawer.getByText('Ada · Bob')).toBeVisible();
  await page.getByRole('button', { name: 'Present options' }).click();
  const popup = context.waitForEvent('page');
  await page.getByText('Live Q&A & remotes').click();
  const host = await popup;
  const panel = host.locator('[data-live-panel]');
  await expect(panel.getByText('Ada', { exact: true })).toBeVisible();
  await expect(panel.getByText('Bob', { exact: true })).toBeVisible();
  await host.getByRole('button', { name: 'Start session' }).click();
  const url = await panel.getByRole('textbox', { name: 'Audience' }).inputValue();
  await page.getByRole('button', { name: 'Share this tab' }).click();
  await expect(panel.getByText('Streaming your real slide frames')).toBeVisible();
  await panel.getByRole('button', { name: 'Remotes' }).click();
  const bobLink = await panel.getByRole('textbox', { name: 'Bob' }).inputValue();
  await panel.getByRole('combobox', { name: 'Remotes' }).selectOption({ index: 0 });
  const remote = await panel.getByRole('textbox', { name: 'Ada' }).inputValue();
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const viewer = await browser.newPage({ viewport: { width: 375, height: 812 } });
  try {
    await phone.goto(remote);
    await expect(phone.getByPlaceholder(/Private to this presenter/)).toHaveValue(
      'Welcome from Ada',
    );
    await expect(phone.getByText('You have control')).toBeVisible();
    const bob = await browser.newPage({ viewport: { width: 390, height: 844 } });
    try {
      await bob.goto(bobLink);
      await expect(bob.getByText('In control Ada')).toBeVisible();
      await expect(bob.getByRole('button', { name: /Next slide/ })).toBeDisabled();
    } finally {
      await bob.close();
    }
    await viewer.goto(url);
    await expect(viewer.getByRole('img')).toBeVisible();
    await viewer.getByPlaceholder('What would you like to ask?').fill('Where is the demo?');
    await viewer.getByRole('button', { name: 'Ask', exact: true }).click();
    await panel.getByRole('button', { name: 'Q&A 1' }).click();
    await panel.getByRole('button', { name: 'Show on screen' }).click();
    await expect(page.getByText('Audience question')).toBeVisible();
    await expect(page.getByText('Where is the demo?')).toBeVisible();
    await expect(viewer.getByText('On screen')).toBeVisible();
    await panel.getByRole('button', { name: 'Clear screen' }).click();
    await expect(page.getByText('Audience question')).toHaveCount(0);
    await phone.getByRole('button', { name: 'Laser' }).click();
    const frame = await phone.getByRole('img').boundingBox();
    if (!frame) throw new Error('The phone has no slide frame');
    await phone.mouse.move(frame.x + frame.width * 0.25, frame.y + frame.height * 0.5);
    await phone.mouse.down();
    await phone.mouse.move(frame.x + frame.width * 0.5, frame.y + frame.height * 0.5, { steps: 4 });
    await expect(page.locator('[data-remote-laser]')).toHaveCSS('opacity', '1');
    await expect(viewer.locator('[data-remote-laser]')).toHaveCSS('opacity', '1');
    await phone.mouse.up();
    await expect(page.locator('[data-remote-laser]')).toHaveCSS('opacity', '0');
  } finally {
    await phone.close();
    await viewer.close();
  }
});

function samplePowerPoint() {
  const style = {
    font: 'Arial',
    sizePx: 64,
    bold: false,
    italic: false,
    underline: false,
    strike: false,
    color: { r: 10, g: 20, b: 30, a: 1 },
    letterSpacingPx: 0,
    baselineShift: null,
    shadow: null,
    outline: null,
  };
  return zipSync(
    buildPptxFiles({
      images: [],
      slides: [
        {
          background: null,
          notes: 'Private PowerPoint note',
          nodes: [
            {
              kind: 'text',
              name: 'Title',
              box: { x: 100, y: 120, w: 900, h: 160 },
              rotationDeg: 0,
              flipV: false,
              paragraphs: [
                {
                  lineSpacingPx: 72,
                  align: 'l',
                  bullet: null,
                  marginLeftPx: 0,
                  indentPx: 0,
                  endSizePx: 64,
                  lines: [{ runs: [{ text: 'Original text', style }], sizePx: 64 }],
                },
              ],
            },
          ],
        },
        { background: null, notes: null, nodes: [] },
      ],
    }),
  );
}

for (const format of ['zip', 'pptx', 'pdf']) {
  test('imports and edits ' + format + ' on the canvas after reload', async ({ page }) => {
    await page.setContent(
      '<style>@page{size:960px 540px;margin:0}body{font:32px Arial;margin:60px}</style>Original text',
    );
    const bytes =
      format === 'pdf'
        ? await page.pdf({ preferCSSPageSize: true })
        : format === 'pptx'
          ? samplePowerPoint()
          : zipSync({
              'index.jsx': strToU8(
                "import { Title } from './title'; export default [() => <div><Title/></div>];",
              ),
              'title.tsx': strToU8(
                'export const Title=()=> <h1 style={{fontSize:70,padding:48}}>Original text</h1>;',
              ),
            });
    await page.goto('/');
    await page.getByRole('button', { name: 'Import', exact: true }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('input[type=file]').setInputFiles({
      name: 'sample-' + format + '.' + format,
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(bytes),
    });
    if (format === 'pptx') await expect(dialog.getByText('2 pages')).toBeVisible();
    await dialog.getByRole('button', { name: 'Import (1)' }).click();
    await dialog.getByRole('link', { name: 'Open' }).click();
    const element = editorCanvas(page).getByText('Original text', { exact: true });
    await expect(element).toHaveAttribute('data-slide-loc', /\d+:\d+/);
    await element.dblclick();
    await expect(element).toHaveAttribute('contenteditable', 'true');
    await element.fill('Saved changes');
    const saved = page.waitForResponse(
      (r) => r.url().includes('/__edit') && r.request().method() === 'POST',
    );
    await page.keyboard.press('ControlOrMeta+s');
    expect(await (await saved).json()).toMatchObject({ changed: true, results: [{ ok: true }] });
    await page.reload();
    await expect(editorCanvas(page).getByText('Saved changes', { exact: true })).toBeVisible();
  });
}
