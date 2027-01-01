import { pmApi } from './pmApi';
import type { Attachment } from '../types/pm';

/**
 * Paste or drop an image / video / PDF / Office, CSV, text or zip file into ANY text box in the dashboard (task descriptions, comments, notes,
 * meeting minutes…). The file is uploaded to Cloudflare R2 and a Markdown link — ![name](url) — is inserted at the
 * cursor, like pasting a screenshot into GitHub or Slack. Installed once for the whole PM app.
 */

/** Non-image files that can be pasted, dropped and previewed. Keep in step with PmMedia.php and PmMediaController. */
export const FILE_EXT = 'pdf|mp4|mov|webm|docx?|xlsx?|pptx?|csv|txt|zip|html?';

const IMG = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
const FILE = new RegExp(String.raw`(?<!!)\[([^\]]+)\]\((https?:\/\/[^)\s]+\.(?:${FILE_EXT})(?:\?[^)\s]*)?)\)`, 'gi');

/**
 * Taskmandu displays descriptions as plain text, not Markdown.
 * Convert pasted media markup into a direct URL teammates can copy into a browser.
 */
export function plainMediaUrls(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\\?\(\[(https?:\/\/[^\]\s]+)\]\((https?:\/\/[^)\s]+)\)\)/g, '$2')
    .replace(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g, '$1')
    .replace(/(?<!!)\[[^\]]+\]\((https?:\/\/[^)\s]+)\)/gi, '$1')
    .replace(/&#x20;|&#32;|&nbsp;/gi, ' ');
}

/** Every image/file link written in a piece of text, as Taskmandu attachments. */
export function mediaIn(text: string): Attachment[] {
  const out: Attachment[] = [];
  for (const m of text.matchAll(IMG)) out.push({ name: m[1] || 'image', size: '', url: m[2] });
  for (const m of text.matchAll(FILE)) out.push({ name: m[1], size: '', url: m[2] });
  return out.filter((a, i) => out.findIndex((b) => b.url === a.url) === i);
}

/** Existing attachments plus any newly pasted into `text`; undefined when nothing new (so nothing is sent). */
export function mergeAttachments(existing: Attachment[] | undefined, text: string): Attachment[] | undefined {
  const have = existing ?? [];
  const add = mediaIn(text).filter((a) => !have.some((b) => b.url === a.url));
  return add.length ? [...have, ...add] : undefined;
}

type Field = HTMLTextAreaElement | HTMLInputElement;

const isTextField = (el: EventTarget | null): el is Field =>
  el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && ['text', 'search', ''].includes(el.type));

const accepted = (f: File) => /^(image\/|video\/(mp4|quicktime|webm)|application\/pdf)/.test(f.type) || new RegExp(String.raw`\.(${FILE_EXT})$`, 'i').test(f.name);

/** React controlled inputs only notice changes made through the native setter plus an input event. */
function setValue(el: Field, value: string, caret?: number) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  if (caret !== undefined) el.setSelectionRange(caret, caret);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  if (el instanceof HTMLTextAreaElement) refreshEditor(el);
}

let toastEl: HTMLDivElement | null = null;
function toast(message: string, ms = 4000) {
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.setAttribute('role', 'status');
    toastEl.style.cssText = 'position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:9999;background:#0f172a;color:#fff;padding:8px 14px;border-radius:10px;font-size:13px;max-width:90vw;box-shadow:0 8px 24px rgba(0,0,0,.25)';
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = message;
  toastEl.style.display = 'block';
  window.clearTimeout((toast as any).t);
  (toast as any).t = window.setTimeout(() => { if (toastEl) toastEl.style.display = 'none'; }, ms);
}


/**
 * A text box can only hold text, so a pasted image shows there as `![name](url)`. This adds a live strip of
 * thumbnails right under any text box that contains pasted media, so you see the picture while you edit.
 * It is plain DOM (no React) so it works for every text box in the app without wiring each one.
 */
const PREVIEW_ATTR = 'data-pm-media-preview';
function syncPreview(el: Field) {
  const items = mediaIn(el.value ?? '');
  const next = el.nextElementSibling;
  let box = next instanceof HTMLElement && next.hasAttribute(PREVIEW_ATTR) ? next : null;
  if (!items.length) { box?.remove(); return; }
  const sig = items.map((a) => a.url).join('|');
  if (box && box.dataset.sig === sig) return;
  if (!box) {
    box = document.createElement('div');
    box.setAttribute(PREVIEW_ATTR, '');
    box.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;margin-top:6px';
    el.insertAdjacentElement('afterend', box);
  }
  box.dataset.sig = sig;
  box.replaceChildren(...items.map((a) => {
    const link = document.createElement('a');
    link.href = a.url; link.target = '_blank'; link.rel = 'noopener noreferrer'; link.title = a.name;
    if (/\.(jpe?g|png|gif|webp|svg|heic)(\?|$)/i.test(a.url)) {
      const img = document.createElement('img');
      img.referrerPolicy = 'no-referrer'; // some hosts block hot-linking by Referer
      img.onerror = () => { // say so instead of showing nothing
        const bad = document.createElement('span');
        bad.textContent = `⚠ ${a.name} didn't load — click to open it`;
        bad.style.cssText = 'font-size:12px;color:#b45309;border:1px solid #fcd34d;border-radius:6px;padding:4px 8px;background:#fffbeb';
        img.replaceWith(bad);
      };
      img.src = a.url; img.alt = a.name; img.loading = 'lazy';
      img.style.cssText = 'display:block;max-height:96px;max-width:160px;border-radius:8px;border:1px solid #e2e8f0;background:#f8fafc;object-fit:contain';
      link.appendChild(img);
    } else {
      link.textContent = `📄 ${a.name}`;
      link.style.cssText = 'font-size:12px;color:#334155;border:1px solid #e2e8f0;border-radius:6px;padding:4px 8px;background:#f8fafc';
    }
    return link;
  }));
}


/* ------------------------------------------------------------------------------------------------------------
 * Inline pictures. A <textarea> can only hold characters, so once a text box contains a pasted image it is swapped
 * for an editable block that shows the picture on the exact line it was pasted. The text box underneath stays the
 * source of truth (hidden, same value, same events), so every form keeps working and still saves the same
 * `![name](url)` Markdown that Taskmandu and the rest of the app already understand.
 * ---------------------------------------------------------------------------------------------------------- */
type Editor = HTMLDivElement & { _ta?: HTMLTextAreaElement; _last?: string };
const editors = new WeakMap<HTMLTextAreaElement, Editor>();
const MEDIA_SPLIT = new RegExp(String.raw`(!\[[^\]]*\]\(https?:\/\/[^)\s]+\)|(?<!!)\[[^\]]+\]\(https?:\/\/[^)\s]+\.(?:${FILE_EXT})(?:\?[^)\s]*)?\))`, 'gi');
const HAS_MEDIA = new RegExp(String.raw`!\[[^\]]*\]\(https?:\/\/|\[[^\]]+\]\(https?:\/\/[^)\s]+\.(?:${FILE_EXT})`, 'i');

function mediaNode(md: string): HTMLElement {
  const img = /^!\[([^\]]*)\]\((.+)\)$/.exec(md);
  if (img) {
    const el = document.createElement('img');
    el.src = img[2]; el.alt = img[1] || 'image'; el.title = img[1] || ''; el.referrerPolicy = 'no-referrer'; el.draggable = false;
    el.contentEditable = 'false'; el.dataset.md = md;
    el.style.cssText = 'display:inline-block;vertical-align:top;max-width:100%;max-height:240px;margin:4px 0;border-radius:8px;border:1px solid #e2e8f0;background:#f8fafc;object-fit:contain;cursor:default';
    el.onerror = () => { el.style.cssText += ';padding:4px 8px;font-size:12px;color:#b45309;border-color:#fcd34d;background:#fffbeb'; };
    return el;
  }
  const file = /^\[([^\]]+)\]/.exec(md);
  const chip = document.createElement('span');
  chip.contentEditable = 'false'; chip.dataset.md = md; chip.textContent = `📄 ${file?.[1] ?? 'file'}`;
  chip.style.cssText = 'display:inline-block;margin:2px 0;font-size:12px;color:#334155;border:1px solid #e2e8f0;border-radius:6px;padding:2px 8px;background:#f8fafc';
  return chip;
}

function build(ed: Editor, value: string) {
  const nodes: Node[] = [];
  value.split(MEDIA_SPLIT).forEach((part, i) => { if (i % 2) nodes.push(mediaNode(part)); else if (part) nodes.push(document.createTextNode(part)); });
  ed.replaceChildren(...nodes);
}

/** Editor content back to the Markdown text the text box holds. */
function ser(node: Node): string {
  let out = '';
  node.childNodes.forEach((c) => {
    if (c.nodeType === 3) out += (c as Text).data.replace(/\u00a0/g, ' ');
    else if (c instanceof HTMLElement) {
      if (c.dataset.md) out += c.dataset.md;
      else if (c.tagName === 'BR') out += '\n';
      else { const inner = ser(c); if (out && !out.endsWith('\n')) out += '\n'; out += inner; }
    }
  });
  return out;
}

function caretOffset(ed: Editor): number {
  const sel = window.getSelection();
  if (!sel?.rangeCount || !ed.contains(sel.anchorNode)) return ser(ed).length;
  const pre = document.createRange();
  pre.selectNodeContents(ed);
  pre.setEnd(sel.getRangeAt(0).startContainer, sel.getRangeAt(0).startOffset);
  const holder = document.createElement('div');
  holder.appendChild(pre.cloneContents());
  return ser(holder).length;
}

function setCaretAt(ed: Editor, offset: number) {
  const r = document.createRange();
  let placed = false;
  for (const c of Array.from(ed.childNodes)) {
    if (c.nodeType === 3) {
      const len = (c as Text).data.length;
      if (offset <= len) { r.setStart(c, offset); placed = true; break; }
      offset -= len;
    } else if (c instanceof HTMLElement && c.dataset.md) {
      if (offset === 0) { r.setStartBefore(c); placed = true; break; }
      offset -= Math.min(offset, c.dataset.md.length);
    }
  }
  if (!placed) { r.selectNodeContents(ed); r.collapse(false); } else r.collapse(true);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
}

function forward(ta: HTMLTextAreaElement, type: 'focusin' | 'focusout') {
  ta.dispatchEvent(new FocusEvent(type, { bubbles: true })); // so the form's own onFocus / onBlur still run
}

function ensureEditor(ta: HTMLTextAreaElement): Editor {
  const have = editors.get(ta);
  if (have?.isConnected) return have;
  const ed = document.createElement('div') as Editor;
  ed._ta = ta;
  ed.className = ta.className;
  ed.setAttribute('data-pm-editor', '');
  ed.setAttribute('role', 'textbox');
  ed.setAttribute('aria-multiline', 'true');
  const label = ta.getAttribute('aria-label');
  if (label) ed.setAttribute('aria-label', label);
  try { ed.contentEditable = 'plaintext-only'; } catch { /* older Firefox */ }
  if (ed.contentEditable !== 'plaintext-only') ed.contentEditable = 'true';
  const h = ta.offsetHeight || (ta.rows || 3) * 24 + 16;
  ed.style.cssText = `display:block;width:100%;box-sizing:border-box;white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto;resize:vertical;min-height:${h}px;max-height:70vh`;
  ta.nextElementSibling?.hasAttribute(PREVIEW_ATTR) && ta.nextElementSibling.remove(); // the picture is inline now
  ta.insertAdjacentElement('afterend', ed);
  ta.style.display = 'none';
  editors.set(ta, ed);
  build(ed, ta.value);
  ed._last = ta.value;

  const push = () => { const v = ser(ed); if (v !== ed._last) { ed._last = v; setValue(ta, v); } };
  ed.addEventListener('input', push);
  const upload = (files: File[]) => { const at = caretOffset(ed); ta.setSelectionRange(at, at); void insertFiles(ta, files); };
  ed.addEventListener('paste', (e) => {
    const files = Array.from(e.clipboardData?.files ?? []).filter(accepted);
    e.preventDefault();
    if (files.length) upload(files);
    else document.execCommand('insertText', false, e.clipboardData?.getData('text/plain') ?? '');
  });
  ed.addEventListener('dragover', (e) => { if (Array.from(e.dataTransfer?.types ?? []).includes('Files')) e.preventDefault(); });
  ed.addEventListener('drop', (e) => {
    const files = Array.from(e.dataTransfer?.files ?? []).filter(accepted);
    if (!files.length) return;
    e.preventDefault(); ed.focus(); upload(files);
  });
  ed.addEventListener('focus', () => forward(ta, 'focusin'));
  ed.addEventListener('blur', () => forward(ta, 'focusout'));
  ta.addEventListener('focus', () => ed.focus()); // label clicks / code that focuses the box
  if (document.activeElement === ta) { ed.focus(); setCaretAt(ed, ta.selectionStart ?? ta.value.length); }
  return ed;
}

/** The text box changed from outside (an upload finished, a form reset): redraw the editor from it. */
function refreshEditor(ta: HTMLTextAreaElement) {
  const ed = editors.get(ta);
  if (!ed || ta.value === ed._last) return;
  const focused = document.activeElement === ed;
  ed._last = ta.value;
  build(ed, ta.value);
  if (focused) setCaretAt(ed, ta.selectionStart ?? ta.value.length);
}

function syncAllPreviews() {
  document.querySelectorAll<Field>('textarea, input[type="text"]').forEach((el) => {
    if (el instanceof HTMLTextAreaElement) {
      const ed = editors.get(el);
      if (ed?.isConnected) { refreshEditor(el); return; }
      if (!el.readOnly && !el.disabled && HAS_MEDIA.test(el.value)) { ensureEditor(el); return; }
    }
    if (el.value.includes('](http') || el.nextElementSibling?.hasAttribute(PREVIEW_ATTR)) syncPreview(el);
  });
  // leftovers whose text box React has removed
  document.querySelectorAll<Editor>('[data-pm-editor]').forEach((ed) => { if (!ed._ta?.isConnected) ed.remove(); });
  document.querySelectorAll(`[${PREVIEW_ATTR}]`).forEach((b) => { const p = b.previousElementSibling; if (!(p instanceof HTMLTextAreaElement || p instanceof HTMLInputElement)) b.remove(); });
}

let seq = 0;
async function insertFiles(el: Field, files: File[]) {
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? start;

  const marks = files.map(() => `⏳uploading-${Date.now()}-${seq++}⏳`);
  const block = marks.map((m) => `${m}`).join('\n');
  const needsBreak = start > 0 && el.value[start - 1] !== '\n' && el instanceof HTMLTextAreaElement ? '\n' : '';
  setValue(el, el.value.slice(0, start) + needsBreak + block + el.value.slice(end), start + needsBreak.length + block.length);
  toast(files.length > 1 ? `Uploading ${files.length} files…` : 'Uploading…', 15000);

  let ok = 0;
  let failed = false;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    let replacement = '';
    try {
      const name = !f.name || /^image\.\w+$/i.test(f.name) ? `screenshot-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}` : f.name;
      const { data } = await pmApi.uploadMedia(new File([f], name, { type: f.type }));
      const label = data.name.replace(/[\[\]()]/g, '');
      replacement = f.type.startsWith('image/') ? `![${label}](${data.url})` : `[${label}](${data.url})`;
      ok++;
    } catch (e: any) {
      toast(e?.response?.data?.message ?? e?.response?.data?.errors?.file?.[0] ?? "Couldn't upload that file.", 15000);
      failed = true;
    }
    // The text may have moved on while uploading: swap the placeholder wherever it is now.
    if (el.value.includes(marks[i])) setValue(el, replacement ? el.value.replace(marks[i], replacement) : el.value.replace(marks[i] + '\n', '').replace(marks[i], ''));
  }
  if (ok && el instanceof HTMLTextAreaElement && el.isConnected && !el.readOnly && !el.disabled) ensureEditor(el);
  if (ok && !failed) toast(ok > 1 ? `${ok} files added` : 'Added', 1500);
}

/** The "Attach file" button: phones can't drag or paste a file, so pick one and add it at the end of the box. */
export function attachFiles(el: Field, files: File[]) {
  const ok = files.filter(accepted);
  if (ok.length < files.length) toast("That file type can't be attached.", 6000);
  if (!ok.length) return;
  el.setSelectionRange(el.value.length, el.value.length);
  void insertFiles(el, ok);
}

export function installPasteMedia(): () => void {
  const onPaste = (e: ClipboardEvent) => {
    if (!isTextField(e.target) || e.target.readOnly || e.target.disabled) return;
    const files = Array.from(e.clipboardData?.files ?? []).filter(accepted);
    if (!files.length) return; // plain text paste: leave the browser alone
    e.preventDefault();
    void insertFiles(e.target, files);
  };
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const onDragOver = (e: DragEvent) => { if (isTextField(e.target) && hasFiles(e)) e.preventDefault(); };
  const onDrop = (e: DragEvent) => {
    if (!isTextField(e.target) || e.target.readOnly || e.target.disabled) return;
    const files = Array.from(e.dataTransfer?.files ?? []).filter(accepted);
    if (!files.length) return;
    e.preventDefault();
    e.target.focus();
    void insertFiles(e.target, files);
  };
  const onInput = (e: Event) => { if (isTextField(e.target)) syncPreview(e.target); };
  const timer = window.setInterval(() => { if (!document.hidden) syncAllPreviews(); }, 500); // catches values React sets (opening an item to edit, clearing a form)
  document.addEventListener('input', onInput);
  document.addEventListener('focusin', onInput);
  document.addEventListener('paste', onPaste);
  document.addEventListener('dragover', onDragOver);
  document.addEventListener('drop', onDrop);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener('input', onInput);
    document.removeEventListener('focusin', onInput);
    document.removeEventListener('paste', onPaste);
    document.removeEventListener('dragover', onDragOver);
    document.removeEventListener('drop', onDrop);
  };
}
