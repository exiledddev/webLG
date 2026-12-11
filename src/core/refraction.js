/**
 * Bezel refraction profile (1D ray trace across the bezel).
 *
 * Geometry (cross-section through the bezel, x = distance inward from the edge, z = up):
 *
 *   surface   z = H(x) = thickness · h(x / bezelWidth)
 *   viewer    looks straight down: incident ray d = (0, -1)
 *   backdrop  the plane z = 0 (bottom of the glass)
 *
 * Surface normal (pointing up/out of the glass):
 *   n = (-H'(x), 1) / sqrt(1 + H'(x)^2)
 *
 * Snell's law in vector form, n1 = 1 (air), n2 = ior, η = n1/n2:
 *   cosI = -n·d = 1 / sqrt(1 + H'^2)
 *   cosT = sqrt(1 - η^2 (1 - cosI^2))
 *   T    = η d + (η cosI - cosT) n
 *
 * The refracted ray T starts at (x, H(x)) and travels down to z = 0, landing at
 *   x' = x + H(x) · Tx / |Tz|
 * so the displacement is
 *   disp(x) = H(x) · Tx / |Tz|
 *
 * SIGN CONVENTION: disp > 0 means the ray lands further INWARD (toward the
 * element's center). Convex profiles (H' > 0) give disp ≥ 0: a pixel on the
 * bezel shows backdrop content from further inside, so the content is
 * stretched outward toward the rim (magnifying / converging lens look).
 * Concave slopes give disp < 0 (content pulled in from outside).
 */
import { surfaces, derivative } from './surfaces.js';

const cache = new Map();

/**
 * @param {object} o
 * @param {string|((t:number)=>number)} [o.surface='convexSquircle'] key of `surfaces` or a custom h(t)
 * @param {number} o.bezelWidth bezel width in CSS px
 * @param {number} o.thickness glass height in CSS px at h = 1
 * @param {number} [o.ior=1.5] index of refraction of the glass
 * @param {number} [o.samples=128] number of samples along t ∈ [0,1]
 * @returns {{ samples: Float32Array, maxDisplacement: number }}
 *   samples[i] = displacement (CSS px, along the inward normal) at t = i/(samples-1);
 *   maxDisplacement = max |samples[i]| (≥ 0). Results are memoized per parameter set
 *   (for string surfaces), so treat the returned object as read-only.
 */
export function refractionProfile({
  surface = 'convexSquircle',
  bezelWidth,
  thickness,
  ior = 1.5,
  samples = 128,
} = {}) {
  const fn = typeof surface === 'function' ? surface : surfaces[surface] || surfaces.convexSquircle;
  const key = typeof surface === 'string' ? [surface, bezelWidth, thickness, ior, samples].join('|') : null;
  if (key && cache.has(key)) return cache.get(key);

  const n = Math.max(2, samples | 0);
  const out = new Float32Array(n);
  const eta = 1 / ior;
  const bw = Math.max(1e-6, bezelWidth);
  let max = 0;

  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const H = thickness * fn(t);
    // dH/dx = (thickness / bezelWidth) · dh/dt
    const slope = (thickness / bw) * derivative(fn, t, 1e-5);

    const len = Math.sqrt(1 + slope * slope);
    const nx = -slope / len;
    const nz = 1 / len;
    const cosI = nz; // -n·d with d = (0,-1)
    const k = 1 - eta * eta * (1 - cosI * cosI);
    let disp = 0;
    if (k > 0) {
      const cosT = Math.sqrt(k);
      const f = eta * cosI - cosT;
      const tx = f * nx; // + η·0
      const tz = -eta + f * nz;
      disp = H * (tx / Math.abs(tz || 1e-9));
    }
    if (!Number.isFinite(disp)) disp = 0;
    out[i] = disp;
    if (Math.abs(disp) > max) max = Math.abs(disp);
  }

  const result = { samples: out, maxDisplacement: max };
  if (key) cache.set(key, result);
  return result;
}

/**
 * Linear interpolation into a profile's samples at t ∈ [0,1]; 0 for t outside [0,1).
 * @param {Float32Array} samples
 * @param {number} t
 */
export function sampleProfile(samples, t) {
  if (!(t >= 0) || t >= 1) return 0;
  const f = t * (samples.length - 1);
  const i = Math.floor(f);
  const a = samples[i];
  const b = samples[Math.min(i + 1, samples.length - 1)];
  return a + (b - a) * (f - i);
}
