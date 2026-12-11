/**
 * Feature detection for SVG filters inside `backdrop-filter`.
 *
 * Only Chromium renders `backdrop-filter: url(#svgFilter)`. Safari and Firefox
 * either reject the value or accept it in CSS.supports() but render nothing,
 * so CSS.supports alone is not trustworthy: we require a Chromium engine too.
 * Chromium detection: navigator.userAgentData brands (Chrome, Edge, Opera, … all
 * list "Chromium"), falling back to a "Chrome/" UA token (iOS Chrome is "CriOS",
 * which is WebKit and correctly excluded).
 * @returns {boolean}
 */
export function supportsBackdropSVG() {
  if (typeof navigator === 'undefined' || typeof CSS === 'undefined' || !CSS.supports) return false;
  const brands = navigator.userAgentData && navigator.userAgentData.brands;
  const chromium = brands
    ? brands.some((b) => /Chromium|Google Chrome/i.test(b.brand))
    : /\b(Chrome|Chromium)\//.test(navigator.userAgent) && !/Firefox\//.test(navigator.userAgent);
  return (
    chromium &&
    (CSS.supports('backdrop-filter', 'url(#x)') || CSS.supports('-webkit-backdrop-filter', 'url(#x)'))
  );
}
