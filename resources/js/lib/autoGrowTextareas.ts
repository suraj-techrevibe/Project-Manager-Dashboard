/**
 * Fallback for browsers without CSS `field-sizing: content` (Firefox, older Safari): every textarea in the app
 * grows to fit its text when you type, paste or focus it. Height stays within the min/max set in app.css.
 */
export function autoGrowTextareas(): void {
  if (typeof window === 'undefined' || CSS.supports?.('field-sizing', 'content')) return;
  const grow = (el: EventTarget | null) => {
    if (!(el instanceof HTMLTextAreaElement) || el.rows === 1) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  };
  document.addEventListener('input', (e) => grow(e.target), true);
  document.addEventListener('focusin', (e) => grow(e.target), true);
}
