import { Fragment, useState, type ReactNode } from 'react';
import { FILE_EXT } from '../../lib/pasteMedia';

const URL_RE = /((?:https?:\/\/|www\.)[^\s<>"'`]+)/gi;
const TRAIL = /[.,;:!?)\]}'"]+$/;
// ![name](url) = pasted image; [name](url.ext) = pasted file. Same syntax lib/pasteMedia.ts writes.
const MEDIA_RE = new RegExp(String.raw`!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)|(?<!!)\[([^\]]+)\]\((https?:\/\/[^)\s]+\.(?:${FILE_EXT})(?:\?[^)\s]*)?)\)`, 'gi');

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

/** A pasted image; if it can't load, say so (with the name) instead of leaving an empty gap. */
export function MediaImg({ url, name, className }: { url: string; name: string; className: string }) {
  const [bad, setBad] = useState(false);
  if (bad) return <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-800">⚠ {name} didn't load — click to open it</span>;
  return <img src={url} alt={name} loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} className={className} />;
}

function links(text: string, keyBase: string): ReactNode {
  return text.split(URL_RE).map((part, i) => {
    if (i % 2 === 0) return <Fragment key={`${keyBase}-${i}`}>{part}</Fragment>;
    const tail = part.match(TRAIL)?.[0] ?? '';
    const url = tail ? part.slice(0, -tail.length) : part;
    return <Fragment key={`${keyBase}-${i}`}><a href={/^www\./i.test(url) ? `https://${url}` : url} target="_blank" rel="noopener noreferrer" className="break-all text-indigo-700 underline hover:text-indigo-900" onClick={stop}>{url}</a>{tail}</Fragment>;
  });
}

/**
 * Shows text with every web address turned into a link that opens in a new tab, and every pasted image / file
 * (the Markdown the paste-to-upload feature inserts) as a clickable preview instead of raw `![name](url)` text.
 * Plain text stays plain.
 */
export default function Linkify({ children }: { children?: ReactNode }) {
  if (typeof children !== 'string' || !children) return <>{children}</>;
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of children.matchAll(MEDIA_RE)) {
    const at = m.index ?? 0;
    let before = children.slice(last, at);
    if (before.endsWith('\n')) before = before.slice(0, -1); // the block preview already breaks the line
    if (before) out.push(<Fragment key={`t${n++}`}>{links(before, `t${n}`)}</Fragment>);
    const isImage = m[2] !== undefined;
    const url = (isImage ? m[2] : m[4]) as string;
    const name = ((isImage ? m[1] : m[3]) || (isImage ? 'image' : 'file')).trim();
    out.push(isImage
      ? <a key={`m${n++}`} href={url} target="_blank" rel="noopener noreferrer" title={name} onClick={stop} className="my-1 block w-fit max-w-full">
          <MediaImg url={url} name={name} className="max-h-56 max-w-full rounded-lg border border-slate-200 bg-slate-50 object-contain" />
        </a>
      : <a key={`m${n++}`} href={url} target="_blank" rel="noopener noreferrer" title={name} onClick={stop} className="my-1 inline-flex max-w-full items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100">
          <span aria-hidden>📄</span><span className="truncate">{name}</span>
        </a>);
    last = at + m[0].length;
    if (children[last] === '\n') last += 1;
  }
  if (last === 0) return <>{links(children, 'u')}</>;
  const rest = children.slice(last);
  if (rest) out.push(<Fragment key={`t${n++}`}>{links(rest, `t${n}`)}</Fragment>);
  return <>{out}</>;
}
