import { pmApi } from './pmApi';
import type { Attachment } from '../types/pm';

/**
 * Paste or drop an image / video / PDF into ANY text box in the dashboard (task descriptions, comments, notes,
 * meeting minutes…). The file is uploaded to Cloudflare R2 and a Markdown link — ![name](url) — is inserted at the
 * cursor, like pasting a screenshot into GitHub or Slack. Installed once for the whole PM app.
 */

const IMG = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
const FILE = /(?<!!)\[([^\]]+)\]\((https?:\/\/[^)\s]+\.(?:pdf|mp4|mov|webm)(?:\?[^)\s]*)?)\)/gi;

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

const accepted = (f: File) => /^(image\/|video\/(mp4|quicktime|webm)|application\/pdf)/.test(f.type);

/** React controlled inputs only notice changes made through the native setter plus an input event. */
function setValue(el: Field, value: string, caret?: number) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  if (caret !== undefined) el.setSelectionRange(caret, caret);
  el.dispatchEvent(new Event('input', { bubbles: true }));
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

function syncAllPreviews() {
  document.querySelectorAll<Field>('textarea, input[type="text"]').forEach((el) => { if (el.value.includes('](http') || el.nextElementSibling?.hasAttribute(PREVIEW_ATTR)) syncPreview(el); });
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
  if (ok && !failed) toast(ok > 1 ? `${ok} files added` : 'Added', 1500);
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
  const timer = window.setInterval(() => { if (!document.hidden) syncAllPreviews(); }, 1000); // catches values React sets (opening an item to edit, clearing a form)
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
