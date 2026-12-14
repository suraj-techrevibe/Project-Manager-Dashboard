import { mediaIn } from '../../../lib/pasteMedia';
import { SafeImage } from '../SafeImage';

/** Thumbnails of the images / files pasted into a piece of text. Renders nothing when there are none. */
export function MediaPreview({ text }: { text: string }) {
  const items = mediaIn(text ?? '');
  if (!items.length) return null;
  return (
    <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {items.map((a) => {
        const img = /\.(jpe?g|png|gif|webp|svg|heic)(\?|$)/i.test(a.url);
        return (
          <li key={a.url} className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
            <a href={a.url} target="_blank" rel="noreferrer" title={a.name} className="block">
              {img ? <SafeImage src={a.url} alt={a.name} className="h-24 w-full object-cover" /> :<div className="flex h-24 items-center justify-center text-2xl text-slate-400">📄</div>}
              <div className="truncate px-2 py-1 text-[11px] text-slate-600">{a.name}</div>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
