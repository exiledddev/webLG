/**
 * Bezel surface height profiles.
 *
 * Each function maps t ∈ [0,1] to a normalized height h ∈ [0,1]:
 *   t = 0  → outer edge of the glass (silhouette)
 *   t = 1  → inner end of the bezel, where the flat top begins
 *
 * The physical height at distance x (px) inside the edge is
 *   H(x) = thickness · h(x / bezelWidth)
 * so the slope used for refraction is
 *   dH/dx = (thickness / bezelWidth) · h'(t).
 *
 * All profiles have h'(1) = 0 so the bezel joins the flat top smoothly
 * (no displacement seam where the bezel ends).
 */

const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);

/** Hermite smoothstep between edges e0 and e1. */
const smoothstep = (e0, e1, x) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

export const surfaces = {
  /**
   * Quarter circle: h = sqrt(1 - (1 - t)^2).
   * Vertical tangent at the edge (very strong bending at the rim), flat at t=1.
   */
  convexCircle(t) {
    const u = 1 - clamp01(t);
    return Math.sqrt(1 - u * u);
  },

  /**
   * Quarter superellipse (squircle, exponent 4): h = (1 - (1 - t)^4)^(1/4).
   * Default. Like the circle but rises faster and flattens earlier, which gives
   * the softer Apple-like transition: refraction is concentrated close to the rim
   * and the interior stays clean.
   */
  convexSquircle(t) {
    const u = 1 - clamp01(t);
    return Math.pow(1 - u * u * u * u, 0.25);
  },

  /**
   * Concave bowl: h = 1 - sqrt(1 - (1 - t)^2).
   * Height falls inward, so rays bend outward (diverging lens): displacement
   * values come out negative.
   */
  concave(t) {
    const u = 1 - clamp01(t);
    return 1 - Math.sqrt(1 - u * u);
  },

  /**
   * Raised lip: a squircle rise that dips slightly before the flat top.
   *   h = convexSquircle(t) · (1 - 0.15 · smoothstep(0.5, 1, t))
   * Rises to ~1 around mid-bezel, then settles at 0.85 with zero slope at t=1.
   * The dip part has negative slope, so the inner half of the bezel refracts
   * slightly outward: a "rolled rim" look.
   */
  lip(t) {
    return surfaces.convexSquircle(t) * (1 - 0.15 * smoothstep(0.5, 1, clamp01(t)));
  },
};

/**
 * Numeric slope dh/dt via central difference (one-sided at the ends).
 * Profiles like convexCircle have an infinite slope at t=0; the finite
 * difference returns a large but finite value, which is what we want for
 * a numerically stable Snell evaluation.
 * @param {(t:number)=>number} fn height profile
 * @param {number} t position in [0,1]
 * @param {number} [eps=1e-4] step
 * @returns {number}
 */
export function derivative(fn, t, eps = 1e-4) {
  const a = Math.max(0, t - eps);
  const b = Math.min(1, t + eps);
  return (fn(b) - fn(a)) / (b - a);
}
