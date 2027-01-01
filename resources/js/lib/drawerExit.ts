/**
 * Popups are removed from the page the moment they close, so CSS alone cannot animate them out.
 * This puts the removed node back for a moment, as a picture only, and slides it away.
 */
const SELECTOR = '.pm-drawer, .pm-bottom, [data-pm-drawer]';
let installed = false;

export function installDrawerExit() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const scrolled = new WeakMap<Element, number>();
  document.addEventListener('scroll', (e) => { if (e.target instanceof Element) scrolled.set(e.target, e.target.scrollTop); }, true);

  new MutationObserver((records) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const record of records) {
      record.removedNodes.forEach((node) => {
        if (!(node instanceof HTMLElement) || node.isConnected || node.classList.contains('pm-leaving')) return;
        if (!node.matches(SELECTOR) && !node.querySelector('[data-pm-drawer]')) return;
        node.classList.add('pm-leaving');
        node.setAttribute('inert', '');
        node.setAttribute('aria-hidden', 'true');
        document.body.appendChild(node);
        [node, ...Array.from(node.querySelectorAll('*'))].forEach((el) => { const top = scrolled.get(el); if (top) el.scrollTop = top; });
        window.setTimeout(() => node.remove(), 280);
      });
    }
  }).observe(document.body, { childList: true, subtree: true });
}
