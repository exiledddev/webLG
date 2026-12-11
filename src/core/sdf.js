/**
 * Signed distance to a rounded rectangle occupying [0,w] × [0,h] with corner radius r.
 *
 * Standard box SDF in the frame centered on the rect:
 *   p = (x - w/2, y - h/2)
 *   q = |p| - (w/2 - r, h/2 - r)
 *   corner region (q.x > 0 and q.y > 0):  d = |q| - r,          outward normal = sign(p) · q / |q|
 *   otherwise (straight edges / interior): d = max(q.x, q.y) - r, outward normal = axis of the larger q
 *
 * Returned `dist = -d`: positive inside (px to the nearest edge), negative outside.
 * The normal is always a finite unit vector (never NaN, also at the exact center
 * where the "nearest edge" is ambiguous; any choice is fine there because the
 * displacement is 0 in the flat interior).
 *
 * @param {number} x px, origin top-left of the rect
 * @param {number} y px
 * @param {number} w width px
 * @param {number} h height px
 * @param {number} r corner radius px (clamped to [0, min(w,h)/2])
 * @returns {{ dist: number, nx: number, ny: number }}
 */
export function roundedRectSDF(x, y, w, h, r) {
  const hw = w / 2;
  const hh = h / 2;
  const rr = Math.max(0, Math.min(r || 0, hw, hh));
  const px = x - hw;
  const py = y - hh;
  const sx = px < 0 ? -1 : 1;
  const sy = py < 0 ? -1 : 1;
  const qx = Math.abs(px) - (hw - rr);
  const qy = Math.abs(py) - (hh - rr);

  if (qx > 0 && qy > 0) {
    const len = Math.hypot(qx, qy);
    return { dist: rr - len, nx: (sx * qx) / len, ny: (sy * qy) / len };
  }
  if (qx > qy) return { dist: rr - qx, nx: sx, ny: 0 };
  return { dist: rr - qy, nx: 0, ny: sy };
}
