// Sanity tests for the pure-math core modules. Run: node scripts/test-core.mjs
import assert from 'node:assert/strict';
import { surfaces, derivative } from '../src/core/surfaces.js';
import { refractionProfile, sampleProfile } from '../src/core/refraction.js';
import { roundedRectSDF } from '../src/core/sdf.js';
import { relativeLuminance, contrastRatio, adaptiveTone } from '../src/core/contrast.js';

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok', name); };
const near = (a, b, e = 1e-6, msg) => assert.ok(Math.abs(a - b) <= e, `${msg ?? ''} expected ${b}, got ${a}`);

ok('surface endpoints', () => {
  for (const k of ['convexCircle', 'convexSquircle']) {
    near(surfaces[k](0), 0, 1e-9, k);
    near(surfaces[k](1), 1, 1e-9, k);
  }
  near(surfaces.concave(0), 1, 1e-9);
  near(surfaces.concave(1), 0, 1e-9);
  near(surfaces.lip(1), 0.85, 1e-9);
  for (const k in surfaces) for (let t = 0; t <= 1; t += 0.01) {
    const h = surfaces[k](t);
    assert.ok(h >= 0 && h <= 1 + 1e-9, `${k}(${t}) = ${h}`);
    assert.ok(Number.isFinite(derivative(surfaces[k], t)));
  }
  near(derivative(surfaces.convexSquircle, 1), 0, 1e-3, 'flat top');
  near(derivative(surfaces.convexCircle, 0.5), 0.5 / Math.sqrt(0.75), 1e-4, 'circle slope');
});

ok('refraction profiles', () => {
  for (const surface in surfaces) {
    const p = refractionProfile({ surface, bezelWidth: 16, thickness: 40 });
    assert.equal(p.samples.length, 128);
    assert.ok(p.samples.every(Number.isFinite), surface);
    assert.ok(p.maxDisplacement > 0, surface);
    near(p.samples[127], 0, 1e-3, `${surface} zero at t=1`);
    console.log(`   ${surface.padEnd(15)} max=${p.maxDisplacement.toFixed(2)}px  t=.1:${sampleProfile(p.samples, 0.1).toFixed(2)} t=.5:${sampleProfile(p.samples, 0.5).toFixed(2)}`);
  }
  const cvx = refractionProfile({ surface: 'convexSquircle', bezelWidth: 16, thickness: 40 });
  assert.ok(Math.min(...cvx.samples) >= 0, 'convex bends inward (positive)');
  const ccv = refractionProfile({ surface: 'concave', bezelWidth: 16, thickness: 40 });
  assert.ok(Math.max(...ccv.samples) <= 1e-6, 'concave bends outward (negative)');
  const flat = refractionProfile({ surface: 'convexSquircle', bezelWidth: 16, thickness: 40, ior: 1 });
  near(flat.maxDisplacement, 0, 1e-6, 'ior=1 → no refraction');
  const strong = refractionProfile({ surface: 'convexSquircle', bezelWidth: 16, thickness: 40, ior: 2 });
  assert.ok(strong.maxDisplacement > cvx.maxDisplacement, 'higher ior → more displacement');
  assert.equal(sampleProfile(cvx.samples, 1), 0);
  assert.equal(sampleProfile(cvx.samples, -0.1), 0);
});

ok('rounded rect SDF', () => {
  const W = 300, H = 120, R = 60;
  const c = roundedRectSDF(150, 60, W, H, R);
  near(c.dist, 60, 1e-9, 'center');
  assert.ok(Number.isFinite(c.nx) && Number.isFinite(c.ny));
  for (const [x, y] of [[10, 30], [150, 5], [40, 100], [290, 60], [3, 3], [-5, 60], [320, -10]]) {
    const a = roundedRectSDF(x, y, W, H, R);
    const b = roundedRectSDF(W - x, y, W, H, R);
    const v = roundedRectSDF(x, H - y, W, H, R);
    near(a.dist, b.dist, 1e-9, 'mirror x'); near(a.nx, -b.nx, 1e-9); near(a.ny, b.ny, 1e-9);
    near(a.dist, v.dist, 1e-9, 'mirror y'); near(a.ny, -v.ny, 1e-9);
    near(Math.hypot(a.nx, a.ny), 1, 1e-9, 'unit normal');
  }
  const top = roundedRectSDF(150, 4, W, H, R);
  near(top.dist, 4, 1e-9); near(top.ny, -1, 0);
  // corner arc: point on the 45° diagonal of the top-left arc, 10px inside
  const k = R - (R - 10) / Math.SQRT2;
  const corner = roundedRectSDF(k, k, W, H, R);
  near(corner.dist, 10, 1e-9, 'corner dist'); near(corner.nx, -Math.SQRT1_2, 1e-9); near(corner.ny, -Math.SQRT1_2, 1e-9);
  assert.ok(roundedRectSDF(0.5, 0.5, W, H, R).dist < 0, 'outside the arc');
  const sq = roundedRectSDF(5, 5, 100, 100, 0);
  near(sq.dist, 5, 1e-9, 'r=0');
  const pillCenter = roundedRectSDF(60, 60, 120, 120, 60);
  assert.ok(Number.isFinite(pillCenter.nx) && Number.isFinite(pillCenter.ny), 'circle center no NaN');
});

ok('contrast', () => {
  near(relativeLuminance(255, 255, 255), 1, 1e-9);
  near(relativeLuminance(0, 0, 0), 0, 1e-9);
  near(contrastRatio(1, 0), 21, 1e-9);
  near(contrastRatio(0, 1), 21, 1e-9);
  near(contrastRatio(relativeLuminance(118, 118, 118), 1), 4.54, 0.01, '#767676 on white');
  assert.equal(adaptiveTone(0.95).tone, 'light');
  assert.equal(adaptiveTone(0.01).tone, 'dark');
  for (let L = 0; L <= 1; L += 0.05) {
    const r = adaptiveTone(L);
    assert.ok(r.contrast >= 4.5 - 1e-9, `L=${L.toFixed(2)} → ${r.tone} contrast ${r.contrast}`);
    assert.match(r.tint, /^rgba\(/);
  }
});

console.log(`\n${n} groups passed`);
