import { Fragment, type ReactNode } from 'react';

const URL_RE = /((?:https?:\/\/|www\.)[^\s<>"'`]+)/gi;
const TRAIL = /[.,;:!?)\]}'"]+$/;

/** Shows text with every web address turned into a link that opens in a new tab. Plain text stays plain. */
export default function Linkify({ children }: { children?: ReactNode }) {
  if (typeof children !== 'string' || !children) return <>{children}</>;
  return <>{children.split(URL_RE).map((part, i) => {
    if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
    const tail = part.match(TRAIL)?.[0] ?? '';
    const url = tail ? part.slice(0, -tail.length) : part;
    return <Fragment key={i}><a href={/^www\./i.test(url) ? `https://${url}` : url} target="_blank" rel="noopener noreferrer" className="break-all text-indigo-700 underline hover:text-indigo-900" onClick={(e) => e.stopPropagation()}>{url}</a>{tail}</Fragment>;
  })}</>;
}
