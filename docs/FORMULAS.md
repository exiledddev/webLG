# webLG core formulas

Everything here is implemented in `src/core/`. Units are CSS px unless noted.

## 1. Bezel geometry

The glass is a rounded rectangle. A band of width `bezelWidth` along the silhouette is curved;
everything further inside is a flat top. `t` measures position across the bezel:

```
            t=0                 t=1
             |<-- bezelWidth -->|
                     ___________________________  z = thickness · h(1)   flat top (no refraction)
                 _.-'
              .-'          glass, index n2 = ior
            /
  ---------+------------------------------------  z = 0   backdrop plane
         outer edge                         --> x (inward)
```

```
x = distance inside the edge          (from the SDF, section 3)
t = x / bezelWidth                    (t ≥ 1 → flat interior)
H(x) = thickness · h(t)               surface height
H'(x) = (thickness / bezelWidth) · h'(t)
```

### Height profiles `h(t)` (`surfaces.js`)

```
convexCircle    h = sqrt(1 - (1-t)^2)
convexSquircle  h = (1 - (1-t)^4)^(1/4)                       default; refraction hugs the rim
concave         h = 1 - sqrt(1 - (1-t)^2)                     diverging, displacement < 0
lip             h = convexSquircle(t) · (1 - 0.15·smoothstep(0.5, 1, t))
                                                              rises to ~1, dips to 0.85 at t=1
```

All profiles have `h'(1) = 0`, so the bezel meets the flat top without a seam.
`derivative(fn, t)` is a central difference (one-sided at the ends). The refraction code uses
`eps = 1e-5`, which keeps the infinite slope of the circle at `t=0` large but finite.

## 2. Refraction (`refraction.js`)

The viewer looks straight down. Air `n1 = 1`, glass `n2 = ior`, `η = n1/n2`.

```
incident     d = (0, -1)
normal       n = (-H', 1) / sqrt(1 + H'^2)          points up, out of the glass
cosI         = -n·d = 1 / sqrt(1 + H'^2)
cosT         = sqrt(1 - η^2 · (1 - cosI^2))
refracted    T = η·d + (η·cosI - cosT) · n          (Snell's law, vector form)
```

The refracted ray leaves the surface at height `H(x)` and travels to the backdrop plane `z = 0`:

```
disp(t) = H(x) · T.x / |T.z|
```

`refractionProfile()` samples this at `t_i = i/(samples-1)` into a `Float32Array` and returns
`maxDisplacement = max |disp|`.

**Sign convention:** `disp > 0` means the ray lands further inward, toward the element's center.
Convex profiles have `H' > 0` and give `disp ≥ 0`. A bezel pixel then shows backdrop from further
inside, so the backdrop is stretched out toward the rim, as with a convex lens. Concave slopes give
`disp < 0`, which pulls content in from outside the element.

Checks: `disp = 0` at `t = 1` (flat, `H' = 0`), at `t = 0` for convex profiles (`H = 0`), and everywhere when `ior = 1`.
With the defaults (`convexSquircle`, bezel 16, thickness 40, ior 1.5), `maxDisplacement ≈ 23 px`.

## 3. Rounded-rectangle SDF (`sdf.js`)

The rect spans `[0,w] × [0,h]`, with `r` clamped to `[0, min(w,h)/2]`.

```
p = (x - w/2, y - h/2)
q = |p| - (w/2 - r, h/2 - r)

corner arc   (q.x > 0 and q.y > 0):  d = |q| - r          n = sign(p) · q / |q|
otherwise:                           d = max(q.x, q.y) - r n = sign(p) on the axis of the larger q

dist = -d          (> 0 inside, px to the nearest edge)
```

The normal `n` is the unit outward normal. It is never NaN: at the center the code picks an axis,
which is harmless because the interior has no displacement.

## 4. Displacement map (`maps.js` → `createDisplacementMap`)

For each device pixel, at CSS position `((i+0.5)/dpr, (j+0.5)/dpr)`:

```
t        = dist / bezelWidth
disp     = lerp(profile.samples, t)            0 if t ≥ 1 or dist < 0
(dx, dy) = -n · disp                           inward for disp > 0
R = round(128 + 127 · dx / max)
G = round(128 + 127 · dy / max)
B = 128, A = 255
```

`feDisplacementMap` samples its input at an offset:

```
P'(x, y) = P(x + scale·(R/255 - 0.5), y + scale·(G/255 - 0.5))
R/255 - 0.5 ≈ 0.5 · dx / max          (the bias is 0.5/255·scale, under 0.1 px)
→ scale = 2 · maxDisplacement
```

`scale` is in CSS px because `primitiveUnits = userSpaceOnUse`. It is **not** multiplied by
`dpr`, because Chromium applies the device scale itself (verified: the dpr 1 and dpr 2
renders match). `dpr` only sets the map resolution. Maps are memoized by
`(width, height, radius, bezelWidth, dpr, profile)`, and `refractionProfile` memoizes per parameter set.

## 5. Specular map (`createSpecularMap`)

The light direction is in screen space (y points down). `lightAngle` is measured clockwise from 12 o'clock:

```
L = (sin a, -cos a)        a = lightAngle in radians; 0 = top, -45 = top-left (default), 90 = right

key      = max(0,  n·L)^3                         lit rim
back     = 0.6 · max(0, -n·L)^3                   opposite rim (Apple lights both corners)
ambient  = 0.1
falloff  = 0.65·exp(-dist / 1.5px) + 0.35·(1 - t)^2   sharp rim line plus a soft glow, 0 for t ≥ 1
coverage = clamp(dist + 0.5, 0, 1)                anti-aliased silhouette
alpha    = intensity · coverage · falloff · (key + back + ambient)       RGB = white
```

## 6. Filter graph (`filter.js` → `buildFilter`)

```
SourceGraphic (the backdrop)
  └ feGaussianBlur stdDeviation=blur, edgeMode=duplicate              → blurred
  └ feImage (displacement map)                                        → dispMap
  └ feDisplacementMap in=blurred in2=dispMap R/G scale                → refracted
      chromatic c > 0: scales s·(1-c), s, s·(1+c) for R, G, B
      → feColorMatrix keeps one channel each → feComposite arithmetic (k2=k3=1) adds them
  └ feColorMatrix type=saturate values=saturation                     → saturated
  └ feImage (specular map) → feComponentTransfer feFuncA slope=specular
      → feComposite operator=over onto saturated                      → result
```

The filter uses `filterUnits = primitiveUnits = userSpaceOnUse`, region `0 0 width height`,
and `color-interpolation-filters = sRGB` so the map bytes are read as-is. A `bezelWidth` larger
than `min(w,h)/2` is clamped. A missing `radius` defaults to a pill (`min(w,h)/2`).

## 7. Contrast (`contrast.js`)

```
lin(c)  = c/12.92 if c ≤ 0.04045 else ((c + 0.055)/1.055)^2.4        c = channel / 255
L       = 0.2126·lin(R) + 0.7152·lin(G) + 0.0722·lin(B)
ratio   = (L_hi + 0.05) / (L_lo + 0.05)

glass luminance (linear blend approximation):  L_g(a) = L_bg + a · (L_tint - L_bg)
```

`adaptiveTone(L_bg)` tries two tones:

- light: tint white, base α 0.22, text `#1d1d1f`
- dark: tint `rgb(28,28,30)`, base α 0.28, text `#fff`

For each tone it solves `L_g(a)` for the smallest `a ≥` base α that gives `ratio ≥ 4.5`, capped at
α 0.85. It returns the tone that passes and needs the least extra opacity, as
`{ tone, tint, text, alpha, contrast }`.

## Parameters

| Param | Default | Unit | Effect |
|---|---|---|---|
| `bezelWidth` | 16 | px | Width of the curved rim band. Clamped to `min(w,h)/2`. |
| `thickness` | 40 | px | Glass height at `h = 1`. Displacement scales about linearly with it. |
| `ior` | 1.5 | – | Index of refraction. 1 means no bending. |
| `surface` | `convexSquircle` | – | Height profile: `convexCircle`, `convexSquircle`, `concave`, `lip`, or a function `h(t)`. |
| `blur` | 2 | px | `feGaussianBlur` stdDeviation, applied before refraction. |
| `saturation` | 1.6 | – | `feColorMatrix saturate`. |
| `specular` | 0.5 | 0–1 | Opacity of the rim highlight. 0 removes it. |
| `lightAngle` | -45 | deg | Light direction, clockwise from top. -45 is top-left. |
| `chromatic` | 0 | fraction | R/B displacement scale spread, ±c. Try 0.05–0.3. |
| `dpr` | `devicePixelRatio` | – | Map resolution only. |
