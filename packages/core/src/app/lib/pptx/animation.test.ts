import { strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { parseAnimations } from '../animation/spec';
import { buildTimeline } from '../animation/timeline';
import { timingXml } from './animation';
import { buildPptxFiles } from './ooxml';
import type { SceneAnimation, ShapeNode } from './scene';

function animationOf(sources: string[]): SceneAnimation {
  const timeline = buildTimeline(
    sources.map((source, target) => ({ target, specs: parseAnimations(source) })),
  );
  return {
    targets: sources.map((_, i) => [i]),
    steps: timeline.entries.map((e) => ({
      target: e.target,
      spec: e.spec,
      group: e.group,
      start: e.start,
    })),
    auto: timeline.auto,
  };
}

const sp = (id: number) => ({ id, sp: true });
const effects = (xml: string) =>
  [
    ...xml.matchAll(
      /presetID="(\d+)" presetClass="(\w+)" presetSubtype="(\d+)"[^>]*nodeType="(\w+)"/g,
    ),
  ].map(([, id, cls, sub, node]) => `${cls}:${id}:${sub}:${node}`);

describe('timingXml', () => {
  it('maps clicks, with and after onto PowerPoint time blocks', () => {
    const xml = timingXml(
      animationOf([
        'fade trigger=after',
        'fly-in from=left',
        'zoom trigger=with delay=100',
        'pulse trigger=after repeat=3',
        'move x=192 y=-108',
        'fade-out',
      ]),
      [sp(2), sp(3), sp(4), sp(5), sp(6), sp(7)],
    );
    expect(effects(xml)).toEqual([
      'entr:10:0:afterEffect',
      'entr:2:8:clickEffect',
      'entr:53:0:withEffect',
      'emph:26:0:afterEffect',
      'path:0:0:clickEffect',
      'exit:10:0:clickEffect',
    ]);
    // The first group starts with the slide; the rest wait for a click.
    expect(xml.match(/evt="onBegin"/g)).toHaveLength(1);
    expect(xml.match(/<p:cond delay="indefinite"\/>/g)).toHaveLength(4);
    expect(xml).toContain('<p:strVal val="0-#ppt_w/2"/>');
    // The pulse starts its own block once the zoom before it ends, and repeats.
    expect(xml).toContain('<p:cond delay="600"/>');
    expect(xml).toContain('repeatCount="3000"');
    expect(xml).toContain('path="M 0 0 L 0.1 -0.1 E"');
    expect(xml).toMatch(/transition="out" filter="fade".*<p:strVal val="hidden"\/>/);
    expect(xml).toContain('<p:bldP spid="7" grpId="0" animBg="1"/>');
    expect(xml).not.toContain('<p:bldP spid="6"');
  });

  it('skips animations whose element was not written', () => {
    const animation = animationOf(['fade', 'wipe from=top']);
    expect(timingXml(animation, [null, null])).toBe('');
    const xml = timingXml(animation, [null, { id: 9, sp: false }]);
    expect(effects(xml)).toEqual(['entr:22:1:clickEffect']);
    expect(xml).toContain('filter="wipe(down)"');
    expect(xml).not.toContain('<p:bldLst>');
  });
});

describe('animated slides', () => {
  const node = (name: string, x: number): ShapeNode => ({
    kind: 'shape',
    name,
    box: { x, y: 100, w: 200, h: 100 },
    rotationDeg: 0,
    flipV: false,
    geometry: { kind: 'rect' },
    fill: { kind: 'solid', color: { r: 255, g: 0, b: 0, a: 1 } },
    outline: null,
    shadow: null,
  });

  it('groups an element drawn as several shapes and animates the group', () => {
    const animation = animationOf(['fade', 'zoom']);
    animation.targets = [[0, 2], [1]];
    const files = buildPptxFiles({
      images: [],
      slides: [
        {
          background: null,
          notes: null,
          nodes: [node('Card', 0), node('Badge', 300), node('Card text', 20)],
          animation,
        },
      ],
    });
    const xml = strFromU8(files['ppt/slides/slide1.xml']);
    expect(xml).toMatch(
      /<p:grpSp><p:nvGrpSpPr><p:cNvPr id="2" name="Card"\/>.*<p:cNvPr id="3" name="Card"\/>.*<p:cNvPr id="4" name="Card text"\/>.*<\/p:grpSp><p:sp><p:nvSpPr><p:cNvPr id="5" name="Badge"\/>/,
    );
    expect(xml).toContain('<p:spTgt spid="2"/>');
    expect(xml).toContain('<p:spTgt spid="5"/>');
    expect(xml.indexOf('</p:clrMapOvr><p:timing>')).toBeGreaterThan(0);
  });
});
