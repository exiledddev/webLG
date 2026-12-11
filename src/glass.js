// webLG runtime: applies liquid glass to a DOM element.
// Layer 2 of the contract (see docs/CONTRACT.md).

import {
  buildFilter,
  mountFilter,
  unmountFilter,
  supportsBackdropSVG,
  adaptiveTone,
} from './core/index.js';

/** Default options. `bezelWidth: null` means "pick from element size". */
export const defaults = Object.freeze({
  bezelWidth: null,
  thickness: null,
  ior: 1.5,
  surface: 'convexSquircle',
  blur: null, // null = scale with size (crisp on small controls, frostier on big cards)
  saturation: 1.6,
  specular: 0.6,
  lightAngle: -45,
  chromatic: 0,
  tint: null,
  tone: null, // null = inherit from ancestors | 'auto' | 'light' | 'dark'
  radius: null, // px; null = read computed border-radius
  backdropLuminance: null, // 0..1 hint for tone: 'auto'
});

// data-lg-* attribute name -> [option key, parser]
const num = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : undefined;
};
const str = (v) => (v === '' ? undefined : v);
const ATTRS = {
  'data-lg-bezel': ['bezelWidth', num],
  'data-lg-bezel-width': ['bezelWidth', num],
  'data-lg-thickness': ['thickness', num],
  'data-lg-ior': ['ior', num],
  'data-lg-surface': ['surface', str],
  'data-lg-blur': ['blur', num],
  'data-lg-saturation': ['saturation', num],
  'data-lg-specular': ['specular', num],
  'data-lg-light-angle': ['lightAngle', num],
  'data-lg-chromatic': ['chromatic', num],
  'data-lg-tint': ['tint', str],
  'data-lg-radius': ['radius', num],
  'data-lg-luminance': ['backdropLuminance', num],
};

const FALLBACK_FILTER = 'blur(12px) saturate(180%)';

let idCounter = 0;
const registry = new WeakMap();
let supportCache;

function supported() {
  if (supportCache === undefined) {
    try {
      supportCache = !!supportsBackdropSVG();
    } catch {
      supportCache = false;
    }
  }
  return supportCache;
}

function stripUndefined(o) {
  const out = {};
  if (!o) return out;
  for (const k of Object.keys(o)) if (o[k] !== undefined) out[k] = o[k];
  return out;
}

function readAttrs(el, originalTone) {
  const out = {};
  for (const [attr, [key, parse]] of Object.entries(ATTRS)) {
    if (el.hasAttribute(attr)) {
      const v = parse(el.getAttribute(attr));
      if (v !== undefined) out[key] = v;
    }
  }
  if (originalTone) out.tone = originalTone;
  return out;
}

function parseRadius(value, w, h) {
  if (!value) return 0;
  // "12px" or "12px 8px" (elliptical) -> take the first component.
  const first = String(value).trim().split(/\s+/)[0];
  let r;
  if (first.endsWith('%')) r = (parseFloat(first) / 100) * Math.min(w, h);
  else r = parseFloat(first);
  if (!Number.isFinite(r)) r = 0;
  return r;
}

/** Returns the controller already attached to `el`, if any. */
export function getGlass(el) {
  return registry.get(el);
}

/**
 * Turn `el` into liquid glass.
 * @param {HTMLElement} el
 * @param {object} [options] see `defaults`
 * @returns {{ el: HTMLElement, id: string, readonly options: object, readonly mode: 'refract'|'fallback', update(opts?: object): void, rebuild(): void, destroy(): void }}
 */
export function applyGlass(el, options = {}) {
  if (!el || el.nodeType !== 1) throw new TypeError('applyGlass: expected an Element');
  const existing = registry.get(el);
  if (existing) {
    existing.update(options);
    return existing;
  }

  const id = `lg-f-${++idCounter}`;
  const originalTone = el.getAttribute('data-lg-tone');
  let userOpts = stripUndefined(options);
  let opts;
  let size = { w: 0, h: 0, r: -1 };
  let mounted = false;
  let raf = 0;
  let destroyed = false;
  const mode = supported() ? 'refract' : 'fallback';

  function merge() {
    opts = { ...defaults, ...readAttrs(el, originalTone), ...userOpts };
  }

  function applyTone() {
    let tone = opts.tone;
    let toneInfo = null;
    if (tone === 'auto') {
      const lum = opts.backdropLuminance;
      if (typeof lum === 'number') {
        toneInfo = adaptiveTone(lum);
        tone = toneInfo.tone;
      } else {
        tone = 'light';
      }
    }
    if (tone === 'light' || tone === 'dark') el.setAttribute('data-lg-tone', tone);
    else if (originalTone == null) el.removeAttribute('data-lg-tone');

    // Explicit tint wins; otherwise tone:'auto' supplies a contrast-safe tint + text color.
    const tint = opts.tint || (toneInfo && toneInfo.tint);
    if (tint) el.style.setProperty('--lg-glass-tint', tint);
    else el.style.removeProperty('--lg-glass-tint');
    if (toneInfo && toneInfo.text) el.style.setProperty('--lg-glass-text', toneInfo.text);
    else el.style.removeProperty('--lg-glass-text');
  }

  function measure() {
    const w = Math.round(el.offsetWidth);
    const h = Math.round(el.offsetHeight);
    let r;
    if (typeof opts.radius === 'number') r = opts.radius;
    else r = parseRadius(getComputedStyle(el).borderTopLeftRadius, w, h);
    r = Math.round(Math.max(0, Math.min(r, Math.min(w, h) / 2)) * 100) / 100;
    return { w, h, r };
  }

  function filterParams(w, h, r) {
    const minSide = Math.min(w, h);
    let bezel = opts.bezelWidth;
    if (bezel == null) bezel = Math.round(Math.min(minSide * 0.3, 26));
    bezel = Math.max(1, Math.min(bezel, Math.floor(minSide / 2) - 1));
    let thickness = opts.thickness;
    if (thickness == null) thickness = Math.round(Math.min(Math.max(bezel * 2.2, 18), 60));
    let blur = opts.blur;
    if (blur == null) blur = Math.round(Math.min(Math.max((minSide - 40) / 25, 0.5), 5) * 10) / 10;
    return {
      id,
      width: w,
      height: h,
      radius: r,
      bezelWidth: bezel,
      thickness,
      ior: opts.ior,
      surface: opts.surface,
      blur,
      saturation: opts.saturation,
      specular: opts.specular,
      lightAngle: opts.lightAngle,
      chromatic: opts.chromatic,
    };
  }

  function build(force = false) {
    if (destroyed) return;
    if (mode !== 'refract') return;
    const m = measure();
    if (m.w < 4 || m.h < 4) return; // not laid out yet
    if (!force && m.w === size.w && m.h === size.h && m.r === size.r) return;
    size = m;
    const filterEl = buildFilter(filterParams(m.w, m.h, m.r));
    mountFilter(filterEl);
    mounted = true;
    const value = `url(#${id})`;
    el.style.backdropFilter = value;
    el.style.webkitBackdropFilter = value;
  }

  function schedule() {
    if (raf || destroyed) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      build();
    });
  }

  function applyMode() {
    el.classList.add('lg--applied');
    if (mode === 'refract') {
      el.classList.add('lg--refract');
      el.classList.remove('lg--fallback');
    } else {
      el.classList.add('lg--fallback');
      el.classList.remove('lg--refract');
      el.style.backdropFilter = FALLBACK_FILTER;
      el.style.webkitBackdropFilter = FALLBACK_FILTER;
    }
  }

  merge();
  applyTone();
  applyMode();

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
  if (ro) ro.observe(el);
  build();

  const controller = {
    el,
    id,
    get options() {
      return { ...opts };
    },
    get mode() {
      return mode;
    },
    /** Re-merge options (new opts layered over previous ones) and rebuild. */
    update(next) {
      if (destroyed) return;
      if (next) userOpts = { ...userOpts, ...stripUndefined(next) };
      merge();
      applyTone();
      build(true);
    },
    /** Force a filter rebuild (e.g. after changing border-radius via CSS). */
    rebuild() {
      build(true);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
      if (mounted) unmountFilter(id);
      el.style.backdropFilter = '';
      el.style.webkitBackdropFilter = '';
      el.style.removeProperty('--lg-glass-tint');
      el.style.removeProperty('--lg-glass-text');
      el.classList.remove('lg--refract', 'lg--fallback', 'lg--applied');
      if (originalTone == null) el.removeAttribute('data-lg-tone');
      else el.setAttribute('data-lg-tone', originalTone);
      registry.delete(el);
    },
  };
  registry.set(el, controller);
  return controller;
}
