import { strToU8, zipSync } from 'fflate';
import { CANVAS_HEIGHT, CANVAS_WIDTH } from './sdk';

export type Style = Record<string, string | number | undefined>;
export type ImportedPage = { elements: string[]; background: string; note?: string };

const round = (value: number) => Math.round(value * 100) / 100;

// Letterboxes a source page of any aspect ratio into the slide canvas.
export function fitPage(width: number, height: number) {
  if (!(width > 0 && height > 0)) throw new Error('Invalid page size');
  const scale = Math.min(CANVAS_WIDTH / width, CANVAS_HEIGHT / height);
  return {
    scale,
    left: (CANVAS_WIDTH - width * scale) / 2,
    top: (CANVAS_HEIGHT - height * scale) / 2,
  };
}

export function styleProp(style: Style): string {
  const entries = Object.entries(style).flatMap(([key, value]) =>
    value === undefined || value === ''
      ? []
      : [`${key}: ${typeof value === 'number' ? round(value) : JSON.stringify(value)}`],
  );
  return `style={{ ${entries.join(', ')} }}`;
}

export function textElement(text: string, style: Style): string {
  return `<div ${styleProp({ position: 'absolute', whiteSpace: 'pre-wrap', ...style })}>{${JSON.stringify(text)}}</div>`;
}

// Collects pages as JSX with absolutely positioned elements, then writes them
// out as a regular deck folder (`index.tsx` + `assets/`) so every element is
// editable in the inspector after the import.
export class DeckBuilder {
  readonly pages: ImportedPage[] = [];
  private images = new Map<string, { name: string; file: string; bytes: Uint8Array }>();

  image(key: string, bytes: Uint8Array, style: Style): string {
    let image = this.images.get(key);
    if (!image) {
      const n = this.images.size + 1;
      const ext = key.split('.').pop()?.toLowerCase() || 'png';
      image = { name: `image${n}`, file: `assets/image-${n}.${ext}`, bytes };
      this.images.set(key, image);
    }
    return `<img alt="" src={${image.name}} ${styleProp({ position: 'absolute', ...style })} />`;
  }

  source(title: string): string {
    const names = this.pages.map((_, i) => `Page${i + 1}`);
    const notes = this.pages.map((page) => page.note?.trim() || undefined);
    return [
      "import type { Page, SlideMeta } from '@open-slide/core';",
      ...[...this.images.values()].map(
        (image) => `import ${image.name} from ${JSON.stringify(`./${image.file}`)};`,
      ),
      '',
      `export const meta: SlideMeta = { title: ${JSON.stringify(title)}, createdAt: ${JSON.stringify(new Date().toISOString())} };`,
      ...this.pages.flatMap((page, i) => [
        '',
        `const ${names[i]}: Page = () => (`,
        `  <div ${styleProp({ position: 'relative', width: '100%', height: '100%', overflow: 'hidden', background: page.background })}>`,
        ...page.elements.map((element) => `    ${element}`),
        '  </div>',
        ');',
      ]),
      '',
      `export default [${names.join(', ')}] satisfies Page[];`,
      ...(notes.some(Boolean)
        ? [
            '',
            `export const notes: (string | undefined)[] = [${notes.map((note) => (note ? JSON.stringify(note) : 'undefined')).join(', ')}];`,
          ]
        : []),
      '',
    ].join('\n');
  }

  archive(title: string, folder: string): Blob {
    if (this.pages.length === 0) throw new Error('No pages found');
    const files: Record<string, Uint8Array> = {
      [`${folder}/index.tsx`]: strToU8(this.source(title)),
    };
    for (const image of this.images.values()) files[`${folder}/${image.file}`] = image.bytes;
    return new Blob([zipSync(files, { level: 0 })], { type: 'application/zip' });
  }
}
