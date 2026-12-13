import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import {
  deleteSlide,
  editorCanvas,
  readSlideSource,
  slideSourcePath,
  TINY_PNG,
} from './helpers.ts';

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

const NS = {
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
  type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
};

const rels = (links: [string, string, string][]) =>
  `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${NS.rel}">${links
    .map(
      ([id, type, target]) =>
        `<Relationship Id="${id}" Type="${NS.type}/${type}" Target="${target}"/>`,
    )
    .join('')}</Relationships>`;

// The smallest PowerPoint the importer reads: one 16:9 slide with a title,
// a bold red text box, a picture and speaker notes.
function tinyPptx() {
  const shape = (id: number, x: number, y: number, body: string) =>
    `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Box ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="6096000" cy="1143000"/></a:xfrm></p:spPr>` +
    `<p:txBody><a:bodyPr/>${body}</p:txBody></p:sp>`;
  const slide =
    `<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="${NS.p}" xmlns:a="${NS.a}" xmlns:r="${NS.r}"><p:cSld><p:spTree>` +
    shape(
      2,
      914400,
      457200,
      '<a:p><a:r><a:rPr sz="4400"/><a:t>Quarterly review</a:t></a:r></a:p>',
    ) +
    shape(
      3,
      914400,
      2286000,
      '<a:p><a:r><a:rPr sz="2400" b="1"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill></a:rPr><a:t>Revenue up 12%</a:t></a:r></a:p>',
    ) +
    `<p:pic><p:nvPicPr><p:cNvPr id="4" name="Logo"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>` +
    `<p:blipFill><a:blip r:embed="rId2"/></p:blipFill>` +
    `<p:spPr><a:xfrm><a:off x="9144000" y="457200"/><a:ext cx="914400" cy="914400"/></a:xfrm></p:spPr></p:pic>` +
    `</p:spTree></p:cSld></p:sld>`;
  const notes =
    `<?xml version="1.0" encoding="UTF-8"?><p:notes xmlns:p="${NS.p}" xmlns:a="${NS.a}"><p:cSld><p:spTree>` +
    `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:spPr/>` +
    `<p:txBody><a:bodyPr/><a:p><a:r><a:t>Mention the new region</a:t></a:r></a:p></p:txBody></p:sp>` +
    `</p:spTree></p:cSld></p:notes>`;
  return Buffer.from(
    zipSync({
      'ppt/presentation.xml': strToU8(
        `<?xml version="1.0" encoding="UTF-8"?><p:presentation xmlns:p="${NS.p}" xmlns:r="${NS.r}">` +
          `<p:sldIdLst><p:sldId id="256" r:id="rId2"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`,
      ),
      'ppt/_rels/presentation.xml.rels': strToU8(rels([['rId2', 'slide', 'slides/slide1.xml']])),
      'ppt/slides/slide1.xml': strToU8(slide),
      'ppt/slides/_rels/slide1.xml.rels': strToU8(
        rels([
          ['rId2', 'image', '../media/image1.png'],
          ['rId3', 'notesSlide', '../notesSlides/notesSlide1.xml'],
        ]),
      ),
      'ppt/media/image1.png': TINY_PNG,
      'ppt/notesSlides/notesSlide1.xml': strToU8(notes),
    }),
  );
}

// A one-page PDF with a blue square and a line of red Helvetica text. The
// cross-reference offsets are computed, so the file parses without repair.
function tinyPdf() {
  const content =
    '0 0 1 rg 72 300 100 100 re f 1 0 0 rg BT /F1 36 Tf 72 200 Td (Shipped from a PDF) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 640 360] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const offset = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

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

  test('a PowerPoint file becomes a deck with editable text, images and notes', async ({
    page,
  }) => {
    const slideId = await importFile(
      page,
      'Quarterly review.pptx',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      tinyPptx(),
    );

    expect(slideId).toBe('quarterly-review');
    await expect(editorCanvas(page).getByText('Quarterly review')).toBeVisible();
    await expect(editorCanvas(page).getByText('Revenue up 12%')).toHaveCSS(
      'color',
      'rgb(192, 0, 0)',
    );
    const source = await readSlideSource(slideId);
    expect(source).toContain('import image1 from "./assets/image-1.png";');
    expect(source).toContain('"Mention the new region"');
    expect(await readFile(assetPath(slideId, 'image-1.png'))).toEqual(TINY_PNG);
  });

  test('a PDF becomes a deck with its artwork as an image and its text editable', async ({
    page,
  }) => {
    const slideId = await importFile(page, 'Launch plan.pdf', 'application/pdf', tinyPdf());

    expect(slideId).toBe('launch-plan');
    const text = editorCanvas(page).getByText('Shipped from a PDF');
    await expect(text).toBeVisible();
    await expect(text).toHaveCSS('color', 'rgb(255, 0, 0)');
    const source = await readSlideSource(slideId);
    expect(source).toContain('import image1 from "./assets/image-1.png";');
    const png = await readFile(assetPath(slideId, 'image-1.png'));
    expect(png.subarray(1, 4).toString()).toBe('PNG');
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
