import * as React from 'react';
import * as ReactJsxRuntime from 'react/jsx-runtime';
import * as ReactDOM from 'react-dom';
import { ImagePlaceholder } from '../components/image-placeholder';
import { MorphElement } from '../components/morph-element';
import { animate } from './animation/spec';
import { cssVarsToString, defaultDesign, designToCssVars } from './design';
import { useSlidePageNumber } from './page-context';
import {
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  type CompiledSlideBundle,
  type DesignSystem,
  type Page,
  type SlideDeck,
  type SlideMeta,
  type SlideModule,
} from './sdk';
import { Step, Steps, useIsActivePage } from './step-context';
import type { SlideTransition } from './transition';

const OPEN_SLIDE_CORE_SHIM = {
  animate,
  ImagePlaceholder,
  MorphElement,
  cssVarsToString,
  defaultDesign,
  designToCssVars,
  useSlidePageNumber,
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  Step,
  Steps,
  useIsActivePage,
};

const REACT_SHIM = {
  ...React,
  default: React,
};

const JSX_RUNTIME_SHIM = {
  ...ReactJsxRuntime,
  jsxDEV: ReactJsxRuntime.jsx,
};

const REACT_DOM_SHIM = {
  ...ReactDOM,
  default: ReactDOM,
};

const MODULE_EXTENSIONS = [
  '',
  '.tsx',
  '.ts',
  '.jsx',
  '.js',
  '.json',
  '/index.tsx',
  '/index.ts',
  '/index.jsx',
  '/index.js',
];

export function normalizePosixPath(input: string): string {
  const parts = input.replace(/\\/g, '/').split('/');
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length > 0 && stack[stack.length - 1] !== '..') {
        stack.pop();
      } else {
        stack.push('..');
      }
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
}

export function resolveRelativeSpecifier(fromModule: string, specifier: string): string {
  const cleanFrom = normalizePosixPath(fromModule);
  const slash = cleanFrom.lastIndexOf('/');
  const dir = slash >= 0 ? cleanFrom.slice(0, slash) : '';
  const joined = dir ? `${dir}/${specifier}` : specifier;
  const normalized = normalizePosixPath(joined);
  return normalized.startsWith('..') ? normalized : `./${normalized}`;
}

function defaultAssetUrl(slideId: string, relPath: string): string {
  const encodedPath = relPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  return `/__assets/${encodeURIComponent(slideId)}/${encodedPath}`;
}

function injectCompiledCss(slideId: string, cssChunks?: string[]): void {
  if (typeof document === 'undefined' || !cssChunks || cssChunks.length === 0) return;
  const combined = cssChunks.join('\n\n');
  const styleId = `osd-compiled-css-${slideId}`;
  let el = document.getElementById(styleId);
  if (!el) {
    el = document.createElement('style');
    el.id = styleId;
    document.head.appendChild(el);
  }
  if (el.textContent !== combined) {
    el.textContent = combined;
  }
}

export type EvaluateCompiledOptions = {
  stripNotes?: boolean;
  assetUrlResolver?: (relPath: string) => string;
  skipCssInjection?: boolean;
};

export function evaluateCompiledBundle(
  slideId: string,
  bundle: CompiledSlideBundle,
  options?: EvaluateCompiledOptions,
): SlideModule {
  if (!options?.skipCssInjection) {
    injectCompiledCss(slideId, bundle.css);
  }

  const modules = bundle.modules ?? {};
  const assets = bundle.assets ?? {};
  const moduleCache = new Map<string, { exports: Record<string, unknown> }>();

  const resolveAsset = (fromModule: string, specifier: string): string | null => {
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      const normalized = resolveRelativeSpecifier(fromModule, specifier);
      if (Object.hasOwn(assets, normalized)) return assets[normalized];
      const withoutDot = normalized.replace(/^\.\//, '');
      if (Object.hasOwn(assets, withoutDot)) return assets[withoutDot];
    }
    if (Object.hasOwn(assets, specifier)) return assets[specifier];
    if (specifier.startsWith('./assets/')) return normalizePosixPath(specifier.slice(9));
    return null;
  };

  const resolveLocalModuleKey = (fromModule: string, specifier: string): string | null => {
    const base =
      specifier.startsWith('./') || specifier.startsWith('../')
        ? resolveRelativeSpecifier(fromModule, specifier)
        : specifier;
    for (const ext of MODULE_EXTENSIONS) {
      const candidate = `${base}${ext}`;
      if (Object.hasOwn(modules, candidate)) return candidate;
      const withoutDot = candidate.replace(/^\.\//, '');
      if (Object.hasOwn(modules, withoutDot)) return withoutDot;
    }
    return null;
  };

  const loadModule = (moduleKey: string): Record<string, unknown> => {
    const cached = moduleCache.get(moduleKey);
    if (cached) return cached.exports;

    const code = modules[moduleKey];
    if (typeof code !== 'string') {
      throw new Error(`Module not found in compiled slide bundle: ${moduleKey}`);
    }

    if (moduleKey.endsWith('.json')) {
      const parsed = JSON.parse(code) as Record<string, unknown>;
      const wrapped = { __esModule: true, default: parsed, ...parsed };
      moduleCache.set(moduleKey, { exports: wrapped });
      return wrapped;
    }

    const mod: { exports: Record<string, unknown> } = { exports: {} };
    moduleCache.set(moduleKey, mod);

    const localRequire = (specifier: string): unknown => {
      if (specifier === 'react') return REACT_SHIM;
      if (specifier === 'react/jsx-runtime' || specifier === 'react/jsx-dev-runtime') {
        return JSX_RUNTIME_SHIM;
      }
      if (specifier === 'react-dom' || specifier === 'react-dom/client') return REACT_DOM_SHIM;
      if (specifier === '@open-slide/core') return OPEN_SLIDE_CORE_SHIM;

      const assetRelPath = resolveAsset(moduleKey, specifier);
      if (assetRelPath !== null) {
        return options?.assetUrlResolver
          ? options.assetUrlResolver(assetRelPath)
          : defaultAssetUrl(slideId, assetRelPath);
      }

      if (specifier.endsWith('.css')) {
        return {};
      }

      if (specifier.startsWith('./') || specifier.startsWith('../')) {
        const targetKey = resolveLocalModuleKey(moduleKey, specifier);
        if (targetKey) {
          return loadModule(targetKey);
        }
      }

      throw new Error(`Unsupported or missing import "${specifier}" in ${moduleKey}`);
    };

    const fn = new Function('require', 'exports', 'module', 'React', code);
    fn(localRequire, mod.exports, mod, React);
    return mod.exports;
  };

  const entryKey = resolveLocalModuleKey('./', bundle.entry || './index.tsx');
  if (!entryKey) {
    throw new Error(`Entry module "${bundle.entry}" not found in compiled slide bundle`);
  }

  const exportsObj = loadModule(entryKey);
  const rawPages = exportsObj.default;
  if (!Array.isArray(rawPages) || rawPages.length === 0) {
    throw new Error('Slide entry must export default a non-empty array of page components.');
  }
  const pages = rawPages.filter((p): p is Page => typeof p === 'function');
  if (pages.length === 0) {
    throw new Error('Default export contains no valid React page components.');
  }

  const rawNotes = Array.isArray(exportsObj.notes)
    ? (exportsObj.notes as (string | undefined)[])
    : undefined;
  const rawDurations = Array.isArray(exportsObj.durations)
    ? (exportsObj.durations as (number | undefined)[])
    : undefined;

  return {
    default: pages,
    meta: exportsObj.meta as SlideMeta | undefined,
    design: exportsObj.design as DesignSystem | undefined,
    notes: options?.stripNotes ? undefined : rawNotes,
    durations: rawDurations,
    transition: exportsObj.transition as SlideTransition | undefined,
  };
}

export function evaluateCompiledSlide(
  deck: SlideDeck,
  options?: EvaluateCompiledOptions,
): SlideModule {
  if (!deck.bundle) {
    throw new Error(`Slide "${deck.id}" is missing its compiled bundle.`);
  }
  const mod = evaluateCompiledBundle(deck.id, deck.bundle, options);
  const result: SlideModule = {
    ...mod,
    meta: {
      ...mod.meta,
      ...deck.meta,
    },
    design: deck.design ?? mod.design,
    notes: options?.stripNotes ? undefined : (deck.notes ?? mod.notes),
  };
  compiledModules.add(result);
  return result;
}

const compiledModules = new WeakSet<SlideModule>();

// Stored decks rendered from page data keep their layout server-side, so only
// compiled ones can take structural edits such as inserting an element.
export function isCompiledModule(mod: SlideModule | null | undefined): boolean {
  return !!mod && compiledModules.has(mod);
}
