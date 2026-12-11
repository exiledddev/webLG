/**
 * WCAG 2.x contrast helpers and adaptive glass tone selection.
 */

/** sRGB channel (0–255) → linear light (WCAG formula). */
function lin(c) {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/**
 * WCAG relative luminance: L = 0.2126 R + 0.7152 G + 0.0722 B (linearized channels).
 * @param {number} r 0–255
 * @param {number} g 0–255
 * @param {number} b 0–255
 * @returns {number} 0 (black) … 1 (white)
 */
export function relativeLuminance(r, g, b) {
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * WCAG contrast ratio: (L_hi + 0.05) / (L_lo + 0.05), in [1, 21]. Order-independent.
 */
export function contrastRatio(l1, l2) {
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

const TARGET = 4.5; // WCAG AA, normal text
const MAX_ALPHA = 0.85;

/** Glass palettes. `alpha` is the base tint opacity used when contrast already passes. */
const TONES = {
  light: { rgb: [255, 255, 255], alpha: 0.22, text: '#1d1d1f' },
  dark: { rgb: [28, 28, 30], alpha: 0.28, text: '#ffffff' },
};

/**
 * Pick light or dark glass for a backdrop of given relative luminance so that the
 * glass text reaches contrast ≥ 4.5.
 *
 * Composite approximation (alpha blending done in linear luminance, which is close
 * enough for a decision):
 *   L_glass(a) = L_backdrop + a · (L_tint - L_backdrop)
 * For each tone we solve for the smallest tint alpha a ≥ base alpha with
 *   contrastRatio(L_glass(a), L_text) ≥ 4.5
 * and pick the tone that needs the least extra opacity (ties → higher contrast).
 * Alpha is capped at 0.85.
 *
 * @param {number} luminance backdrop relative luminance in [0,1]
 * @returns {{ tone: 'light'|'dark', tint: string, text: string, alpha: number, contrast: number }}
 */
export function adaptiveTone(luminance) {
  const Lb = Math.min(1, Math.max(0, Number(luminance) || 0));
  const results = Object.entries(TONES).map(([tone, p]) => {
    const Lt = relativeLuminance(...p.rgb);
    const Lx = relativeLuminance(...hexToRgb(p.text));
    // Required glass luminance: text darker than glass → glass must be ≥ need, else ≤ need.
    const textIsDark = Lx < Lt;
    const need = textIsDark ? TARGET * (Lx + 0.05) - 0.05 : (Lx + 0.05) / TARGET - 0.05;
    let a = p.alpha;
    const denom = Lt - Lb;
    if (Math.abs(denom) > 1e-6) {
      const aNeed = (need - Lb) / denom; // solve Lb + a·(Lt-Lb) = need
      const passesAtBase = textIsDark ? Lb + p.alpha * denom >= need : Lb + p.alpha * denom <= need;
      if (!passesAtBase) a = aNeed;
    }
    a = Math.min(MAX_ALPHA, Math.max(p.alpha, a));
    const Lg = Lb + a * (Lt - Lb);
    return { tone, alpha: a, contrast: contrastRatio(Lg, Lx), extra: a - p.alpha, p };
  });
  results.sort((A, B) => {
    const pa = A.contrast >= TARGET;
    const pb = B.contrast >= TARGET;
    if (pa !== pb) return pa ? -1 : 1;
    if (Math.abs(A.extra - B.extra) > 1e-6) return A.extra - B.extra;
    return B.contrast - A.contrast;
  });
  const best = results[0];
  const [r, g, b] = best.p.rgb;
  return {
    tone: best.tone,
    tint: `rgba(${r}, ${g}, ${b}, ${+best.alpha.toFixed(3)})`,
    text: best.p.text,
    alpha: best.alpha,
    contrast: best.contrast,
  };
}

function hexToRgb(hex) {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
