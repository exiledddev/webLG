/**
 * Raster maps for the SVG filter: displacement map and specular (rim highlight) map.
 * Browser-only (needs a <canvas>); both functions are synchronous and memoized.
 *
 * Coordinates: maps cover the element's border box, width × height CSS px,
 * rasterized at width·dpr × height·dpr device pixels. The filter places them
 * with <feImage width=width height=height preserveAspectRatio="none">, so dpr
 * only changes resolution, never the geometry or the feDisplacementMap scale.
 */
import { roundedRectSDF } from './sdf.js';
import { sampleProfile } from './refraction.js';

const dispCache = new Map();
const specCache = new Map();
const profileIds = new WeakMap();
let nextProfileId = 1;
const MAX_CACHE = 64;

function remember(cache, key, value) {
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
  cache.set(key, value);
  return value;
}

function profileKey(profile) {
  let id = profileIds.get(profile);
  if (!id) profileIds.set(profile, (id = nextProfileId++));
  return id;
}

function makeCanvas(W, H) {
  // toDataURL is synchronous only on HTMLCanvasElement (OffscreenCanvas only has
  // the async convertToBlob), so we deliberately use a DOM canvas.
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  return c;
}

/** Iterate device pixels, giving CSS-px SDF info for each pixel center. */
function rasterize({ width, height, radius, dpr }, shade) {
  const W = Math.max(1, Math.round(width * dpr));
  const H = Math.max(1, Math.round(height * dpr));
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const sx = width / W;
  const sy = height / H;
  for (let j = 0; j < H; j++) {
    const y = (j + 0.5) * sy;
    for (let i = 0; i < W; i++) {
      const x = (i + 0.5) * sx;
      const s = roundedRectSDF(x, y, width, height, radius);
      shade(s, d, (j * W + i) * 4);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

/**
 * Displacement map for feDisplacementMap.
 *
 * Per pixel:
 *   dist      = distance inside the nearest edge (px), from roundedRectSDF
 *   t         = dist / bezelWidth
 *   disp      = profile(t)  (linear interpolation; 0 when t ≥ 1 or outside)
 *   (dx, dy)  = -n · disp   (n = unit OUTWARD normal → vector points inward for disp > 0)
 *
 * feDisplacementMap computes  P'(x,y) = P(x + scale·(R/255 - 0.5), y + scale·(G/255 - 0.5)),
 * i.e. each output pixel SAMPLES the input at an offset. With
 *   R = 128 + 127·dx/max,   G = 128 + 127·dy/max   (B = 128, A = 255)
 * R/255 - 0.5 ≈ 0.5·dx/max, so the sampled offset is scale·0.5·dx/max and we need
 *   scale = 2 · max   (CSS px, because primitiveUnits = userSpaceOnUse)
 * to make the offset equal dx. Result: a bezel pixel shows backdrop from `disp` px
 * further inside → backdrop is stretched toward the rim, like a convex lens.
 * (Chromium applies the device scale itself, so scale is NOT multiplied by dpr.)
 *
 * @param {object} o
 * @param {number} o.width CSS px
 * @param {number} o.height CSS px
 * @param {number} o.radius corner radius CSS px
 * @param {number} o.bezelWidth CSS px
 * @param {{samples: Float32Array, maxDisplacement: number}} o.profile from refractionProfile()
 * @param {number} [o.dpr=1]
 * @returns {{ url: string, scale: number }}
 */
export function createDisplacementMap({ width, height, radius, bezelWidth, profile, dpr = 1 }) {
  const key = [width, height, radius, bezelWidth, dpr, profileKey(profile)].join('|');
  const hit = dispCache.get(key);
  if (hit) return hit;

  const max = profile.maxDisplacement || 0;
  const inv = max > 0 ? 1 / max : 0;
  const bw = Math.max(1e-6, bezelWidth);
  const url = rasterize({ width, height, radius, dpr }, (s, d, o) => {
    let vx = 0;
    let vy = 0;
    if (s.dist >= 0) {
      const disp = sampleProfile(profile.samples, s.dist / bw) * inv; // normalized to [-1,1]
      vx = -s.nx * disp;
      vy = -s.ny * disp;
    }
    d[o] = Math.round(128 + 127 * vx);
    d[o + 1] = Math.round(128 + 127 * vy);
    d[o + 2] = 128;
    d[o + 3] = 255;
  });
  return remember(dispCache, key, { url, scale: 2 * max });
}

/**
 * Specular rim-highlight map: white pixels whose alpha is the highlight strength.
 *
 * Light direction L is a screen-space unit vector pointing from the element toward
 * the light. lightAngle is in degrees measured clockwise from straight up
 * (12 o'clock), so 0 = top, -45 = top-left (default), 90 = right:
 *   L = (sin a, -cos a)            (screen y points down)
 *
 * Per pixel with outward normal n and t = dist / bezelWidth:
 *   key     = max(0, n·L)^3               lit side
 *   back    = 0.6 · max(0, -n·L)^3        weaker highlight on the opposite side
 *   light   = intensity · coverage · falloff · (key + back + ambient)
 *   falloff = 0.65·exp(-dist / rimWidth) + 0.35·(1 - t)^2   sharp rim line + soft glow, 0 at t ≥ 1
 *   rimLine = intensity · coverage · ambientLine · exp(-dist / rimWidth)   even bright edge all round
 * coverage = clamp(dist + 0.5, 0, 1) antialiases the silhouette.
 *
 * Optional inner shade (thick glass looks darker just inside the rim, where the
 * steep bezel bends in light from far away and reflects some of it):
 *   shade   = shadeAmount · bump(t) · (1 - 0.6·key)
 *   bump    = max(0, 1 - ((t - tc) / hw)^2)^2,  tc = min(0.45, 10px/bezel), hw = min(0.35, 8px/bezel)
 * value = light + rimLine - shade. value > 0 → white with alpha = value,
 * value < 0 → black with alpha = -value.
 *
 * @param {object} o
 * @param {number} o.width CSS px
 * @param {number} o.height CSS px
 * @param {number} o.radius CSS px
 * @param {number} o.bezelWidth CSS px
 * @param {number} [o.lightAngle=-45] degrees, clockwise from top
 * @param {number} [o.intensity=1]
 * @param {number} [o.dpr=1]
 * @param {number} [o.ambient=0.1] directional-independent share of the highlight
 * @param {number} [o.rimLine=0] extra even rim line all round (clear glass ≈ 0.5)
 * @param {number} [o.rimWidth=1.5] px, decay length of the rim line
 * @param {number} [o.shade=0] strength of the dark band inside the rim (clear glass ≈ 0.2)
 * @returns {string} PNG data URL
 */
export function createSpecularMap({
  width, height, radius, bezelWidth, lightAngle = -45, intensity = 1, dpr = 1,
  ambient = 0.1, rimLine = 0, rimWidth = 1.5, shade = 0,
}) {
  const key = [width, height, radius, bezelWidth, lightAngle, intensity, dpr, ambient, rimLine, rimWidth, shade].join('|');
  const hit = specCache.get(key);
  if (hit) return hit;

  const a = (lightAngle * Math.PI) / 180;
  const Lx = Math.sin(a);
  const Ly = -Math.cos(a);
  const bw = Math.max(1e-6, bezelWidth);
  const url = rasterize({ width, height, radius, dpr }, (s, d, o) => {
    let alpha = 0;
    const t = s.dist / bw;
    if (s.dist > -0.5 && t < 1) {
      const dist = Math.max(0, s.dist);
      const nl = s.nx * Lx + s.ny * Ly;
      const key = Math.pow(Math.max(0, nl), 3);
      const back = 0.6 * Math.pow(Math.max(0, -nl), 3);
      const u = 1 - Math.max(0, t);
      const line = Math.exp(-dist / rimWidth);
      const falloff = 0.65 * line + 0.35 * u * u;
      const coverage = Math.min(1, Math.max(0, s.dist + 0.5));
      alpha = intensity * coverage * (falloff * (key + back + ambient) + rimLine * line);
      if (shade > 0) {
        // Band sits a fixed few px inside the rim (not mid-bezel), so wide bezels
        // such as a whole round lens don't get a dark ring through their middle.
        const tc = Math.min(0.45, 10 / bw);
        const hw = Math.min(0.35, 8 / bw);
        const q = (t - tc) / hw;
        const bump = Math.max(0, 1 - q * q);
        alpha -= shade * bump * bump * (1 - 0.6 * key);
      }
    }
    const c = alpha >= 0 ? 255 : 0;
    d[o] = c;
    d[o + 1] = c;
    d[o + 2] = c;
    d[o + 3] = Math.round(255 * Math.min(1, Math.abs(alpha)));
  });
  return remember(specCache, key, url);
}
