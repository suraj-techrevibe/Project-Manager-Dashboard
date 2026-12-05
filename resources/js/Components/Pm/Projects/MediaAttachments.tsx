import { useEffect, useRef, useState } from 'react';
import { pmApi } from '../../../lib/pmApi';
import type { Attachment } from '../../../types/pm';

const isImage = (a: Attachment) => /\.(jpe?g|png|gif|webp|svg|heic)(\?|$)/i.test(a.url);
const isVideo = (a: Attachment) => /\.(mp4|mov|webm)(\?|$)/i.test(a.url);

/**
 * Images / video / PDF attached to a task or sub-task. Files are uploaded to Cloudflare R2 through
 * /pm/api/media; the task only stores the {name, size, url} pointer, which Taskmandu then shows too.
 * `onChange` gets the full new list (add or remove); the caller decides when to save it.
 */
export function MediaAttachments({ value, onChange, disabled, compact }: { value: Attachment[]; onChange: (next: Attachment[]) => void | Promise<unknown>; disabled?: boolean; compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState<boolean | null>(null);
  const [maxMb, setMaxMb] = useState(10);

  useEffect(() => {
    let live = true;
    pmApi.mediaStatus().then(({ data }) => { if (live) { setReady(data.configured); setMaxMb(data.max_mb); } }).catch(() => { if (live) setReady(null); });
    return () => { live = false; };
  }, []);

  async function pick(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    setError(null);
    const added: Attachment[] = [];
    try {
      for (const f of Array.from(files)) {
        if (f.size > maxMb * 1024 * 1024) { setError(`${f.name} is over ${maxMb} MB.`); continue; }
        const { data } = await pmApi.uploadMedia(f);
        added.push({ name: data.name, size: data.size, url: data.url });
      }
      if (added.length) await onChange([...value, ...added]);
    } catch (e: any) {
      setError(e?.response?.data?.message ?? e?.response?.data?.errors?.file?.[0] ?? "Couldn't upload that file.");
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  const off = busy || disabled || ready === false;

  return (
    <div className="flex flex-col gap-2">
      {value.length > 0 && (
        <ul className={`grid gap-2 ${compact ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'}`}>
          {value.map((a, i) => (
            <li key={a.url + i} className="group relative min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
              <a href={a.url} target="_blank" rel="noreferrer" className="block" title={a.name}>
                {isImage(a) ? (
                  <img src={a.url} alt={a.name} loading="lazy" className="h-24 w-full object-cover" />
                ) : isVideo(a) ? (
                  <video src={a.url} className="h-24 w-full object-cover" muted />
                ) : (
                  <div className="flex h-24 items-center justify-center text-2xl text-slate-400">📄</div>
                )}
                <div className="truncate px-2 py-1 text-[11px] text-slate-600">{a.name}{a.size && <span className="text-slate-400"> · {a.size}</span>}</div>
              </a>
              <button
                type="button"
                onClick={() => onChange(value.filter((_, j) => j !== i))}
                disabled={off}
                title="Remove from this task (the file stays in storage)"
                className="absolute right-1 top-1 hidden rounded bg-white/90 px-1.5 text-xs text-slate-500 shadow hover:text-red-600 group-hover:block disabled:opacity-50"
              >✕</button>
            </li>
          ))}
        </ul>
      )}
      {value.length === 0 && !compact && <p className="text-sm text-slate-400">No images or files yet.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => input.current?.click()} disabled={off} className="rounded-md border border-slate-200 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50">
          {busy ? 'Uploading…' : '＋ Add image / file'}
        </button>
        <input ref={input} type="file" multiple accept="image/*,video/mp4,video/quicktime,video/webm,application/pdf" onChange={(e) => pick(e.target.files)} className="hidden" />
        <span className="text-[11px] text-slate-400">JPG, PNG, GIF, WebP, MP4, PDF · up to {maxMb} MB</span>
      </div>
      {ready === false && <p className="text-xs text-amber-700">Media storage isn’t set up yet — add the R2_* values to .env (see README).</p>}
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}
