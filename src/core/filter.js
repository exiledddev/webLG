/**
 * SVG filter assembly for `backdrop-filter: url(#id)` (Chromium).
 *
 * Pipeline (SourceGraphic = the backdrop behind the element):
 *
 *   SourceGraphic
 *     → feGaussianBlur(blur)                                  "blurred"
 *     → feDisplacementMap(in2 = displacement map, scale)      "refracted"
 *        (chromatic > 0: three displacements with scales
 *         scale·(1-chromatic), scale, scale·(1+chromatic) for R, G, B,
 *         each isolated with feColorMatrix and summed with feComposite arithmetic;
 *         blue bends most, like real dispersion)
 *     → feColorMatrix saturate(saturation)                    "saturated"
 *     → specular map · specular (feComponentTransfer on alpha)
 *       composited over (feComposite operator="over")         result
 *
 * Units: filterUnits = primitiveUnits = userSpaceOnUse, region x=0 y=0 width height
 * (CSS px of the element's border box). color-interpolation-filters = sRGB so the
 * displacement map bytes are used verbatim.
 */
import { refractionProfile } from './refraction.js';
import { createDisplacementMap, createSpecularMap } from './maps.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const HOST_ID = 'weblg-filter-host';

/** Default parameters for buildFilter (and anything layered on top of it). */
export const DEFAULTS = Object.freeze({
  bezelWidth: 16,
  thickness: 40,
  ior: 1.5,
  surface: 'convexSquircle',
  blur: 2,
  saturation: 1.6,
  specular: 0.5,
  lightAngle: -45,
  chromatic: 0,
  rimAmbient: 0.1,
  rimLine: 0,
  shade: 0,
});

function el(name, attrs, parent) {
  const node = document.createElementNS(SVG_NS, name);
  for (const k in attrs) node.setAttribute(k, String(attrs[k]));
  if (parent) parent.appendChild(node);
  return node;
}

function image(parent, result, url, width, height) {
  const img = el('feImage', { result, x: 0, y: 0, width, height, preserveAspectRatio: 'none' }, parent);
  img.setAttribute('href', url);
  img.setAttributeNS(XLINK_NS, 'xlink:href', url);
  return img;
}

/** Channel-isolation matrices: keep one color channel, alpha = 1 where source alpha. */
const ISOLATE = {
  R: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0',
  G: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0',
  B: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0',
};

/**
 * Build the liquid glass filter element (not attached to the DOM).
 * Missing / undefined options fall back to DEFAULTS. `width`, `height` (CSS px) are required;
 * `radius` defaults to min(width, height)/2 (pill) when not given.
 * @param {object} o
 * @param {string} o.id
 * @param {number} o.width
 * @param {number} o.height
 * @param {number} [o.radius]
 * @param {number} [o.dpr] map resolution; defaults to window.devicePixelRatio
 * @returns {SVGFilterElement}
 */
export function buildFilter(o) {
  const p = { ...DEFAULTS };
  for (const k in o) if (o[k] !== undefined && o[k] !== null) p[k] = o[k];
  const width = Math.max(1, p.width);
  const height = Math.max(1, p.height);
  const radius = Math.min(p.radius ?? Math.min(width, height) / 2, width / 2, height / 2);
  const dpr = p.dpr || (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
  // A bezel wider than half the short side would overlap itself; clamp it.
  const bezelWidth = Math.max(0.5, Math.min(p.bezelWidth, Math.min(width, height) / 2));

  const profile = refractionProfile({ surface: p.surface, bezelWidth, thickness: p.thickness, ior: p.ior });
  const disp = createDisplacementMap({ width, height, radius, bezelWidth, profile, dpr });

  const filter = el('filter', {
    id: p.id,
    x: 0,
    y: 0,
    width,
    height,
    filterUnits: 'userSpaceOnUse',
    primitiveUnits: 'userSpaceOnUse',
    'color-interpolation-filters': 'sRGB',
  });

  el('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: p.blur, edgeMode: 'duplicate', result: 'blurred' }, filter);
  image(filter, 'dispMap', disp.url, width, height);

  const dm = (scale, result) =>
    el('feDisplacementMap', { in: 'blurred', in2: 'dispMap', scale, xChannelSelector: 'R', yChannelSelector: 'G', result }, filter);

  const c = Math.max(0, +p.chromatic || 0);
  if (c > 0) {
    dm(disp.scale * (1 - c), 'dispR');
    dm(disp.scale, 'dispG');
    dm(disp.scale * (1 + c), 'dispB');
    el('feColorMatrix', { in: 'dispR', type: 'matrix', values: ISOLATE.R, result: 'onlyR' }, filter);
    el('feColorMatrix', { in: 'dispG', type: 'matrix', values: ISOLATE.G, result: 'onlyG' }, filter);
    el('feColorMatrix', { in: 'dispB', type: 'matrix', values: ISOLATE.B, result: 'onlyB' }, filter);
    // arithmetic: k2·in + k3·in2  → channel-wise sum (alpha clamps to 1)
    el('feComposite', { in: 'onlyR', in2: 'onlyG', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result: 'rg' }, filter);
    el('feComposite', { in: 'rg', in2: 'onlyB', operator: 'arithmetic', k1: 0, k2: 1, k3: 1, k4: 0, result: 'refracted' }, filter);
  } else {
    dm(disp.scale, 'refracted');
  }

  el('feColorMatrix', { in: 'refracted', type: 'saturate', values: p.saturation, result: 'saturated' }, filter);

  if (p.specular > 0) {
    const spec = createSpecularMap({
      width, height, radius, bezelWidth, lightAngle: p.lightAngle, intensity: 1, dpr,
      ambient: p.rimAmbient, rimLine: p.rimLine, shade: p.shade,
    });
    image(filter, 'specMap', spec, width, height);
    const ct = el('feComponentTransfer', { in: 'specMap', result: 'specLayer' }, filter);
    el('feFuncA', { type: 'linear', slope: p.specular, intercept: 0 }, ct);
    el('feComposite', { in: 'specLayer', in2: 'saturated', operator: 'over' }, filter);
  }
  // With specular = 0 the last primitive ("saturated") is the result.
  return filter;
}

function host() {
  let svg = document.getElementById(HOST_ID);
  if (!svg) {
    svg = document.createElementNS(SVG_NS, 'svg');
    svg.id = HOST_ID;
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('width', '0');
    svg.setAttribute('height', '0');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden;pointer-events:none';
    document.body.appendChild(svg);
  }
  return svg;
}

/**
 * Put a filter into the shared hidden <svg> in document.body, replacing any
 * existing element with the same id.
 * @param {SVGFilterElement} filterEl
 * @returns {SVGFilterElement}
 */
export function mountFilter(filterEl) {
  const svg = host();
  const old = filterEl.id && document.getElementById(filterEl.id);
  if (old && old !== filterEl) old.remove();
  svg.appendChild(filterEl);
  return filterEl;
}

/** Remove the filter with this id (no-op if absent). */
export function unmountFilter(id) {
  const node = document.getElementById(id);
  if (node) node.remove();
}
