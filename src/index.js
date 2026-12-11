// webLG public entry point.
export * from './core/index.js';
export { applyGlass, getGlass, defaults as GLASS_DEFAULTS } from './glass.js';

import { applyGlass, getGlass } from './glass.js';

const SELECTOR = '[data-glass]';

function collect(root) {
  const list = [];
  if (!root) return list;
  if (root.nodeType === 1 && root.matches(SELECTOR)) list.push(root);
  if (root.querySelectorAll) list.push(...root.querySelectorAll(SELECTOR));
  return list;
}

/**
 * Apply glass to every `[data-glass]` element under `root` (inclusive).
 * Elements that already have glass are skipped.
 * @param {ParentNode} [root=document]
 * @param {object} [options] passed to applyGlass for newly applied elements
 * @returns {Array} controllers for the newly applied elements
 */
export function autoGlass(root = document, options) {
  const out = [];
  for (const el of collect(root)) {
    if (getGlass(el)) continue;
    out.push(applyGlass(el, options));
  }
  return out;
}

/**
 * Keep glass applied as `[data-glass]` elements are added / removed.
 * Runs autoGlass(root) once, then watches with a MutationObserver.
 * @returns {{ disconnect(): void }}
 */
export function observeGlass(root = document.body, options) {
  autoGlass(root, options);
  const mo = new MutationObserver((records) => {
    for (const rec of records) {
      if (rec.type === 'attributes') {
        const el = rec.target;
        if (el.hasAttribute('data-glass')) {
          if (!getGlass(el)) applyGlass(el, options);
        } else {
          getGlass(el)?.destroy();
        }
        continue;
      }
      for (const n of rec.addedNodes) if (n.nodeType === 1) autoGlass(n, options);
      for (const n of rec.removedNodes) {
        if (n.nodeType !== 1 || n.isConnected) continue;
        for (const el of collect(n)) getGlass(el)?.destroy();
      }
    }
  });
  mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-glass'] });
  return { disconnect: () => mo.disconnect() };
}
