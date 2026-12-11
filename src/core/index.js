/** webLG core (Layer 1): pure math + filter construction. */
export { surfaces, derivative } from './surfaces.js';
export { refractionProfile, sampleProfile } from './refraction.js';
export { roundedRectSDF } from './sdf.js';
export { createDisplacementMap, createSpecularMap } from './maps.js';
export { buildFilter, mountFilter, unmountFilter, DEFAULTS } from './filter.js';
export { supportsBackdropSVG } from './support.js';
export { relativeLuminance, contrastRatio, adaptiveTone } from './contrast.js';
