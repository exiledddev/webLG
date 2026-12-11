# webLG v0.1 module contract

Plain ES modules, no build step, no dependencies. Everything under `src/` is importable from a browser
via `<script type="module">`. Target: Chromium gets full refraction (SVG filter in `backdrop-filter`);
other browsers get a blur + tint + highlight fallback.

## Layer 1: core math (`src/core/`) — owned by the formulas task

| File | Exports |
|---|---|
| `src/core/surfaces.js` | `surfaces` object of height functions `h(t)`, `t ∈ [0,1]` = distance into bezel (0 = outer edge, 1 = flat top), returns height `∈ [0,1]`. Keys: `convexCircle`, `convexSquircle` (default), `concave`, `lip`. Also `derivative(fn, t)` numeric slope helper. |
| `src/core/refraction.js` | `refractionProfile({ surface, bezelWidth, thickness, ior = 1.5, samples = 128 })` → `{ samples: Float32Array /* displacement in px along inward normal, index i ↔ t=i/(samples-1) */, maxDisplacement }`. Uses Snell's law on the surface normal with a vertical incoming ray. |
| `src/core/sdf.js` | `roundedRectSDF(x, y, w, h, r)` → `{ dist /* px inside from nearest edge, >0 inside */, nx, ny /* unit outward normal */ }`. |
| `src/core/maps.js` | `createDisplacementMap({ width, height, radius, bezelWidth, profile, dpr = 1 })` → `{ url /* PNG data URL */, scale /* feDisplacementMap scale */ }`. Encoding: R = 128 + 127·dx/max, G = 128 + 127·dy/max, B = 128, A = 255. `createSpecularMap({ width, height, radius, bezelWidth, lightAngle = -45 /* deg */, intensity = 1, dpr = 1 })` → PNG data URL (white with alpha = rim highlight). |
| `src/core/filter.js` | `buildFilter({ id, width, height, radius, bezelWidth, thickness, ior, surface, blur, saturation, specular, lightAngle, chromatic })` → `SVGFilterElement` (not yet in DOM). `mountFilter(filterEl)` puts it in a shared hidden `<svg>` in `document.body`, replacing any element with the same id. `unmountFilter(id)`. |
| `src/core/support.js` | `supportsBackdropSVG()` → boolean (Chromium-family check + `CSS.supports('backdrop-filter','url(#x)')`). |
| `src/core/contrast.js` | `relativeLuminance(r,g,b)`, `contrastRatio(l1,l2)`, `adaptiveTone(luminance)` → `{ tone: 'light'|'dark', tint: 'rgba(...)', text: '#...' }`. |
| `src/core/index.js` | Re-exports everything above. |

## Layer 2: runtime + components (`src/`) — owned by the components task

| File | Exports |
|---|---|
| `src/glass.js` | `applyGlass(el, options)` → controller `{ update(opts?), destroy() }`. Reads size via `ResizeObserver`, reads radius from computed `border-radius` unless given, builds/mounts a filter with a unique id, sets `el.style.backdropFilter`. Options (all optional): `bezelWidth`, `thickness`, `ior`, `surface`, `blur`, `saturation`, `specular`, `lightAngle`, `tint`, `tone` (`'auto'|'light'|'dark'`). Also reads the same options from `data-lg-*` attributes (`data-lg-bezel="18"`, etc.). |
| `src/index.js` | Re-exports `src/core/index.js`, `applyGlass`, and `autoGlass(root = document)` which applies glass to every `[data-glass]` element and returns the controllers. |
| `src/liquid-glass.css` | Design tokens and component classes listed below. |

### CSS classes (the mockups task builds against these)

Every glass element has class `lg` plus `data-glass` (so `autoGlass()` picks it up).

| Class | What it is |
|---|---|
| `.lg` | Base glass surface: tint, inner rim stroke, soft shadow, highlight pseudo-elements, fallback blur. Content sits above glass layers. |
| `.lg-pill` | Pill button (height 44px, full radius, text + optional icon). Modifiers: `.lg-pill--sm`, `.lg-pill--lg`, `.lg-pill--tinted` (accent colored glass). |
| `.lg-circle` | Small circular icon button, 44px. Modifier `.lg-circle--sm` (32px). |
| `.lg-card` | Card, radius 28px, padding 20px. Slots by convention: `.lg-card__title`, `.lg-card__body`. |
| `.lg-widget` | Square-ish widget tile (e.g. 170×170), radius 32px. `.lg-widget--wide` for 2×1. |
| `.lg-long-card` | Full-width horizontal card / list row container, radius 24px. Children `.lg-row` rows with dividers. |
| `.lg-segmented` | Segmented control container with `.lg-segmented__item` and `.is-active`. |
| `.lg-toolbar` | Floating capsule bar holding circles/pills (tab bar / toolbar). |

Tokens on `:root`: `--lg-tint`, `--lg-tint-dark`, `--lg-accent`, `--lg-text`, `--lg-radius-*`, `--lg-shadow`, `--lg-rim`.
`[data-lg-tone="dark"]` on an element (or set by `tone: 'auto'`) switches to dark-tint glass with light text.

## Layer 3: mockups (`demo/`) — owned by the mockups task

`demo/*.html` pages importing `../src/liquid-glass.css` and `../src/index.js`, calling `autoGlass()`.
Busy, colorful backgrounds (images drawn with CSS gradients/SVG, no external network) so refraction is visible.
`scripts/screenshot.mjs` renders each page with Playwright Chromium to `docs/screenshots/*.png`.
