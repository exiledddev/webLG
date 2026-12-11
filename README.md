# webLG

A liquid glass library for the web. Prototype 0.2.

Glass surfaces bend what is behind them at their edges, using a physical height profile and Snell's law. They also get specular rim highlights, a light blur, a tint, and light/dark tones for contrast. Plain ES modules and one CSS file. No build step, no dependencies.

![Clear glass showcase](docs/screenshots/showcase.jpg)

![Gallery](docs/screenshots/index.jpg)

| Phone | Music | Dark |
|---|---|---|
| ![](docs/screenshots/phone.jpg) | ![](docs/screenshots/music.jpg) | ![](docs/screenshots/dark.jpg) |

## Quick start

```html
<link rel="stylesheet" href="src/liquid-glass.css">

<button class="lg lg-pill" data-glass>Continue</button>
<button class="lg lg-circle" data-glass aria-label="Play">▶</button>
<article class="lg lg-card" data-glass>
  <h3 class="lg-card__title">Title</h3>
  <p class="lg-card__body">Body</p>
</article>

<script type="module">
  import { autoGlass } from './src/index.js';
  const controllers = autoGlass();
  // Tune any surface live:
  controllers[0].update({ bezelWidth: 20, ior: 1.6, surface: 'lip' });
</script>
```

Run the demos with `npm run serve` (port 5173), then open `/demo/`. Re-render the screenshots with `npm run screenshots`. Run the math tests with `node scripts/test-core.mjs`.

## How it works

1. **Surface profile** (`src/core/surfaces.js`): a height function across the bezel. The default is a convex squircle, `h(t) = (1 - (1 - t)^4)^(1/4)`.
2. **Refraction** (`src/core/refraction.js`): a vertical ray hits the surface. Snell's law gives the bent ray, and the bent ray gives a horizontal offset at each point across the bezel.
3. **Displacement map** (`src/core/maps.js`): a rounded-rectangle SDF turns that 1D profile into a 2D vector field. The field is encoded in R/G and fed to `feDisplacementMap`.
4. **Specular map**: a rim highlight from the dot product of the edge normal and a light direction, with a weaker highlight on the opposite side.
5. **Filter** (`src/core/filter.js`): blur, then displacement, then saturation, then the specular overlay. It is applied with `backdrop-filter: url(#id)`.

The full math is in [docs/FORMULAS.md](docs/FORMULAS.md), and the module layout is in [docs/CONTRACT.md](docs/CONTRACT.md).

## Materials

- **`clear`** (default since 0.2): thick, almost untinted glass. It has a wide bezel that bends the backdrop hard, almost no blur, a bright even rim, a faint dark band just inside the rim, and a slight colour fringe. It reads best over calm backdrops.
- **`frosted`**: the 0.1 look, with a thinner bezel, more blur and more saturation. Use it over busy content.

Set it with `data-lg-material="frosted"` on an element or any ancestor, or pass `material` to `applyGlass`.

## Components

`.lg-pill` (`--sm`, `--lg`, `--tinted`), `.lg-circle` (`--sm`, `--tinted`), `.lg-card`, `.lg-widget` (`--wide`), `.lg-long-card` with `.lg-row`, `.lg-segmented`, `.lg-toolbar`. Use `data-lg-tone="dark"` for dark glass, or `tone: 'auto'` with a backdrop luminance hint.

## Browser support

- **Chromium (Chrome, Edge, Arc, Opera):** full refraction.
- **Safari and Firefox:** they don't support SVG filters in `backdrop-filter`, so they get a blur, tint and highlight fallback.

## Known limits in 0.2

- In Chromium, glass nested inside glass refracts only the parent surface, not the page behind it.
- `tone: 'auto'` needs a luminance hint. It doesn't sample the backdrop yet.
- Clear glass over very busy backgrounds makes text hard to read. Switch to `frosted` there, as the music mockup does.
- Maps are rebuilt on resize, not when the device pixel ratio changes. Call `controller.rebuild()` for that.
