import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { deleteSlide, editorCanvas, slideSourcePath, TINY_PNG } from './helpers.ts';

const imported: string[] = [];

test.afterEach(async ({ request }) => {
  for (const id of imported.splice(0)) await deleteSlide(request, id);
});

async function importFile(page: Page, name: string, mimeType: string, buffer: Buffer) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Import', exact: true }).waitFor();
  await page.locator('input[type=file][accept*=".zip"]').setInputFiles({ name, mimeType, buffer });
  await page.waitForURL(/\/s\/[^/?#]+$/);
  const slideId = decodeURIComponent(new URL(page.url()).pathname.split('/').pop() ?? '');
  imported.push(slideId);
  return slideId;
}

const assetPath = (slideId: string, file: string) =>
  path.join(path.dirname(slideSourcePath(slideId)), 'assets', file);

test.describe('importing decks', () => {
  test('a zipped deck folder becomes a new deck', async ({ page }) => {
    const zip = zipSync({
      'Zip import/index.tsx': strToU8(`import type { Page } from '@open-slide/core';
import dot from './assets/dot.png';
export const meta = { title: 'Zip import' };
const One: Page = () => (
  <div style={{ padding: 120, fontSize: 80 }}>
    Unpacked from a zip <img src={dot} alt="" />
  </div>
);
export default [One] satisfies Page[];
`),
      'Zip import/assets/dot.png': TINY_PNG,
    });
    const slideId = await importFile(page, 'zip-import.zip', 'application/zip', Buffer.from(zip));

    expect(slideId).toBe('zip-import');
    await expect(editorCanvas(page).getByText('Unpacked from a zip')).toBeVisible();
    expect(await readFile(assetPath(slideId, 'dot.png'))).toEqual(TINY_PNG);
  });

  test('a file that is not a deck is refused without creating one', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Import', exact: true }).waitFor();
    await page.locator('input[type=file][accept*=".zip"]').setInputFiles({
      name: 'notes.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(zipSync({ 'notes.txt': strToU8('not a deck') })),
    });
    await expect(page.getByText('Could not import the deck')).toBeVisible();
    await expect(page.getByText('no index.tsx found in the archive')).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/');
    expect(existsSync(path.dirname(slideSourcePath('notes')))).toBe(false);
  });
});
