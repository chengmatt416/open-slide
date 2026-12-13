import { unzipSync } from 'fflate';
import { DeckBuilder, fitPage, textElement } from './import-document';
import { SLIDE_EMU_H, SLIDE_EMU_W } from './pptx/units';

type Node = Element | Document | undefined;
type Transform = { left: number; top: number; sx: number; sy: number };

const MAX_SLIDES = 500;
const IMAGE_RE = /\.(png|jpe?g|gif|svg|bmp|webp)$/i;
const SHAPES = new Set(['sp', 'pic', 'cxnSp', 'grpSp', 'graphicFrame']);

const find = (node: Node, name: string) => node?.getElementsByTagNameNS('*', name)[0];
const findAll = (node: Node, name: string) =>
  Array.from(node?.getElementsByTagNameNS('*', name) ?? []);
const child = (node: Node, name: string) =>
  Array.from(node?.children ?? []).find((el) => el.localName === name);
const attr = (node: Element | undefined, name: string) =>
  Array.from(node?.attributes ?? []).find((a) => a.localName === name)?.value;
const num = (node: Element | undefined, name: string, fallback = 0) => {
  const value = Number(attr(node, name));
  return Number.isFinite(value) ? value : fallback;
};

const textOf = (shape: Element) =>
  findAll(shape, 'p')
    .map((p) =>
      Array.from(p.children)
        .map((run) => (run.localName === 'br' ? '\n' : (find(run, 't')?.textContent ?? '')))
        .join(''),
    )
    .join('\n');

function unzip(bytes: Uint8Array) {
  let total = 0;
  let count = 0;
  return unzipSync(bytes, {
    filter: (file) => {
      total += file.originalSize;
      count += 1;
      if (count > 10000 || total > 256 * 1024 * 1024 || file.originalSize > 32 * 1024 * 1024) {
        throw new Error('PowerPoint file is too large');
      }
      return true;
    },
  });
}

function resolveTarget(base: string, target: string) {
  const parts: string[] = [];
  for (const part of (target.startsWith('/') ? target : base + target).split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

function xmlReader(files: Record<string, Uint8Array>) {
  const decoder = new TextDecoder();
  const cache = new Map<string, Document>();
  return (path?: string) => {
    if (!path || !files[path]) return undefined;
    let doc = cache.get(path);
    if (!doc) {
      const source = decoder.decode(files[path]);
      if (/<!DOCTYPE/i.test(source)) throw new Error('Unsupported PowerPoint XML');
      doc = new DOMParser().parseFromString(source, 'application/xml');
      if (find(doc, 'parsererror')) throw new Error(`Invalid PowerPoint XML: ${path}`);
      cache.set(path, doc);
    }
    return doc;
  };
}

// Relationship ids and types of one part, mapped to the zip paths they point at.
function relationships(read: ReturnType<typeof xmlReader>, path: string) {
  const split = path.lastIndexOf('/') + 1;
  const base = path.slice(0, split);
  const links = new Map<string, string>();
  for (const rel of findAll(read(`${base}_rels/${path.slice(split)}.rels`), 'Relationship')) {
    const target = attr(rel, 'Target');
    const id = attr(rel, 'Id');
    if (!target || !id || attr(rel, 'TargetMode') === 'External') continue;
    const resolved = resolveTarget(base, target);
    links.set(id, resolved);
    const type = attr(rel, 'Type')?.split('/').pop();
    if (type) links.set(type, resolved);
  }
  return links;
}

function themeColors(theme: Node) {
  const palette = new Map([
    ['tx1', '#111111'],
    ['bg1', '#ffffff'],
  ]);
  for (const node of Array.from(find(theme, 'clrScheme')?.children ?? [])) {
    const rgb = attr(find(node, 'srgbClr'), 'val') ?? attr(find(node, 'sysClr'), 'lastClr');
    if (!rgb) continue;
    palette.set(node.localName, `#${rgb}`);
    if (node.localName === 'dk1') palette.set('tx1', `#${rgb}`);
    if (node.localName === 'lt1') palette.set('bg1', `#${rgb}`);
  }
  return (node: Node) => {
    const rgb = attr(find(node, 'srgbClr'), 'val');
    if (rgb && /^[a-f0-9]{6}$/i.test(rgb)) return `#${rgb}`;
    return palette.get(attr(find(node, 'schemeClr'), 'val') ?? '');
  };
}

function bounds(xfrm: Element | undefined, tr: Transform) {
  const off = child(xfrm, 'off');
  const ext = child(xfrm, 'ext');
  const rotation = num(xfrm, 'rot') / 60000;
  return {
    left: tr.left + num(off, 'x') * tr.sx,
    top: tr.top + num(off, 'y') * tr.sy,
    width: num(ext, 'cx') * tr.sx,
    height: num(ext, 'cy') * tr.sy,
    transform: rotation ? `rotate(${rotation}deg)` : undefined,
  };
}

export async function importPptx(bytes: Uint8Array): Promise<DeckBuilder> {
  const files = unzip(bytes);
  const read = xmlReader(files);
  const presentationPath = 'ppt/presentation.xml';
  const presentation = read(presentationPath);
  if (!presentation) throw new Error('Not a PowerPoint file');
  const size = find(presentation, 'sldSz');
  const width = num(size, 'cx', SLIDE_EMU_W);
  const height = num(size, 'cy', SLIDE_EMU_H);
  const { left, top, scale } = fitPage(width, height);
  const links = relationships(read, presentationPath);
  const slideIds = findAll(presentation, 'sldId');
  if (slideIds.length > MAX_SLIDES)
    throw new Error(`PowerPoint has more than ${MAX_SLIDES} slides`);

  const deck = new DeckBuilder();
  for (const slideId of slideIds) {
    const rid = Array.from(slideId.attributes).find(
      (a) => a.localName === 'id' && a.namespaceURI,
    )?.value;
    const path = links.get(rid ?? '');
    const slide = read(path);
    if (!path || !slide) throw new Error('PowerPoint slide is missing');
    const rels = relationships(read, path);
    const layoutPath = rels.get('slideLayout');
    const layout = read(layoutPath);
    const masterPath = layoutPath && relationships(read, layoutPath).get('slideMaster');
    const master = read(masterPath);
    const themePath = masterPath && relationships(read, masterPath).get('theme');
    const color = themeColors(read(themePath || 'ppt/theme/theme1.xml'));
    const backgroundNode = find(slide, 'bg') ?? find(layout, 'bg') ?? find(master, 'bg');
    const elements: string[] = [];

    const backgroundImage = rels.get(attr(find(backgroundNode, 'blip'), 'embed') ?? '');
    if (backgroundImage && files[backgroundImage]) {
      elements.push(
        deck.image(backgroundImage, files[backgroundImage], {
          left,
          top,
          width: width * scale,
          height: height * scale,
        }),
      );
    }

    const render = (tree: Element | undefined, tr: Transform) => {
      for (const shape of Array.from(tree?.children ?? [])) {
        if (!SHAPES.has(shape.localName)) continue;
        const placeholder = find(shape, 'ph');
        const kind = attr(placeholder, 'type');
        // Placeholders without their own frame inherit position from the layout.
        const template =
          placeholder &&
          findAll(layout, 'sp').find((candidate) => {
            const ph = find(candidate, 'ph');
            if (!ph) return false;
            const idx = attr(placeholder, 'idx');
            return idx ? idx === attr(ph, 'idx') : kind === attr(ph, 'type');
          });
        const xfrm = find(shape, 'xfrm') ?? find(template, 'xfrm');
        const box = bounds(xfrm, tr);

        if (shape.localName === 'grpSp') {
          const childExt = child(xfrm, 'chExt');
          const childOff = child(xfrm, 'chOff');
          const sx = box.width / num(childExt, 'cx') || tr.sx;
          const sy = box.height / num(childExt, 'cy') || tr.sy;
          render(shape, {
            left: box.left - num(childOff, 'x') * sx,
            top: box.top - num(childOff, 'y') * sy,
            sx,
            sy,
          });
          continue;
        }
        if (!xfrm) {
          box.left = left + width * scale * 0.05;
          box.top = top + height * scale * (kind === 'title' ? 0.07 : 0.28);
          box.width = width * scale * 0.9;
          box.height = height * scale * 0.18;
        }
        if (shape.localName === 'pic') {
          const media = rels.get(attr(find(shape, 'blip'), 'embed') ?? '');
          if (media && files[media] && IMAGE_RE.test(media)) {
            elements.push(deck.image(media, files[media], box));
          }
          continue;
        }

        const props = child(shape, 'spPr');
        const text = textOf(shape);
        const title = kind === 'title' || kind === 'ctrTitle';
        const run = find(shape, 'rPr') ?? find(shape, 'defRPr') ?? find(template, 'defRPr');
        const font = attr(find(run, 'latin'), 'typeface');
        const body = find(shape, 'bodyPr');
        const fill = color(child(props, 'solidFill'));
        const stroke = child(props, 'ln');
        const line = color(child(stroke, 'solidFill'));
        const geometry = attr(find(props, 'prstGeom'), 'prst');
        const align = attr(find(shape, 'pPr'), 'algn');
        const anchor = attr(body, 'anchor');
        if (!text && !fill && !line) continue;
        // Font sizes are hundredths of a point; one point is 12700 EMU.
        const fontSize = num(run, 'sz', title ? 3400 : 1800) * 127 * tr.sy;
        const padding = text
          ? [
              num(body, 'tIns', 45720) * tr.sy,
              num(body, 'rIns', 91440) * tr.sx,
              num(body, 'bIns', 45720) * tr.sy,
              num(body, 'lIns', 91440) * tr.sx,
            ]
              .map((v) => `${Math.round(v * 100) / 100}px`)
              .join(' ')
          : undefined;
        elements.push(
          textElement(text, {
            ...box,
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            padding,
            justifyContent:
              anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start',
            whiteSpace: attr(body, 'wrap') === 'none' ? 'pre' : 'pre-wrap',
            background: fill,
            borderRadius:
              geometry === 'ellipse' ? '50%' : geometry === 'roundRect' ? '10%' : undefined,
            border: line
              ? `${Math.max(1, num(stroke, 'w', 12700) * tr.sx)}px solid ${line}`
              : undefined,
            color: color(child(run, 'solidFill')) ?? color(find(shape, 'fontRef')) ?? '#111111',
            fontFamily: font && !font.startsWith('+') ? font : 'sans-serif',
            fontSize,
            lineHeight: 1.15,
            fontWeight: attr(run, 'b') === '1' ? 700 : 400,
            fontStyle: attr(run, 'i') === '1' ? 'italic' : undefined,
            textAlign: align === 'ctr' ? 'center' : align === 'r' ? 'right' : 'left',
          }),
        );
      }
    };
    render(find(slide, 'spTree'), { left, top, sx: scale, sy: scale });

    const note = findAll(read(rels.get('notesSlide')), 'sp')
      .filter((sp) => attr(find(sp, 'ph'), 'type') === 'body')
      .map(textOf)
      .join('\n');
    deck.pages.push({ elements, note, background: color(backgroundNode) ?? '#ffffff' });
  }
  return deck;
}
