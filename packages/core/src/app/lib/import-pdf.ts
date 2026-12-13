import { GlobalWorkerOptions, getDocument, OPS, Util } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { DeckBuilder, fitPage, textElement } from './import-document';

GlobalWorkerOptions.workerSrc = workerUrl;

const MAX_PAGES = 500;
const DRAW_TEXT = new Set<number>([
  OPS.showText,
  OPS.showSpacedText,
  OPS.nextLineShowText,
  OPS.nextLineSetSpacingShowText,
]);

type Glyph = { unicode?: string } | null;

// Each page becomes its artwork as an image with the text laid over it as
// absolutely positioned text boxes, so the words stay editable.
export async function importPdf(bytes: Uint8Array): Promise<DeckBuilder> {
  const loading = getDocument({ data: bytes, useSystemFonts: true });
  const deck = new DeckBuilder();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable');
  try {
    const pdf = await loading.promise;
    if (pdf.numPages > MAX_PAGES) throw new Error(`PDF has more than ${MAX_PAGES} pages`);
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const original = page.getViewport({ scale: 1 });
      const { left, top, scale } = fitPage(original.width, original.height);
      const viewport = page.getViewport({ scale });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const [content, ops] = await Promise.all([page.getTextContent(), page.getOperatorList()]);
      const items = content.items.flatMap((item) =>
        'str' in item && item.str.trim() && item.height > 0 ? [item] : [],
      );

      // Skipping only the text-drawing operators keeps the rest of the graphics
      // state intact, so scanned pages and vector art render as before. The
      // fill colour in effect is recorded per glyph for the text boxes.
      const colors: string[] = [];
      await page.render({
        canvas,
        viewport,
        operationsFilter: (i: number) => {
          if (items.length === 0 || !DRAW_TEXT.has(ops.fnArray[i])) return true;
          const glyphs = ops.argsArray[i]?.[0] as Glyph[] | undefined;
          if (Array.isArray(glyphs)) {
            for (const glyph of glyphs) {
              if (glyph?.unicode?.trim()) colors.push(String(ctx.fillStyle));
            }
          }
          return false;
        },
      }).promise;
      const image = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png'),
      );
      if (!image) throw new Error(`Could not render PDF page ${n}`);

      const elements = [
        deck.image(`page-${n}.png`, new Uint8Array(await image.arrayBuffer()), {
          left,
          top,
          width: viewport.width,
          height: viewport.height,
        }),
      ];
      let colorIndex = 0;
      for (const item of items) {
        const [a, b, c, d, x, y] = Util.transform(viewport.transform, item.transform);
        const fontSize = Math.hypot(c, d);
        if (!fontSize) continue;
        const style = content.styles[item.fontName];
        const fontFamily = style?.fontFamily || 'sans-serif';
        const angle = Math.atan2(b, a);
        const ascent = (style?.ascent ?? 0.85) * fontSize;
        ctx.font = `${fontSize}px ${fontFamily}`;
        const measured = ctx.measureText(item.str).width;
        const stretch = measured > 0 ? (item.width * scale) / measured : 1;
        elements.push(
          textElement(item.str, {
            left: left + x + Math.sin(angle) * ascent,
            top: top + y - Math.cos(angle) * ascent,
            color: colors[colorIndex] ?? '#111111',
            fontFamily,
            fontSize,
            lineHeight: 1,
            whiteSpace: 'pre',
            direction: item.dir === 'rtl' ? 'rtl' : 'ltr',
            transformOrigin: 'top left',
            transform: `rotate(${Math.round(angle * 10000) / 10000}rad) scaleX(${Math.round(stretch * 10000) / 10000})`,
          }),
        );
        colorIndex += Array.from(item.str.replace(/\s/g, '')).length;
      }
      deck.pages.push({ elements, background: '#ffffff' });
      page.cleanup();
    }
    return deck;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    await loading.destroy();
  }
}
