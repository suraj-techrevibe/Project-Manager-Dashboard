import { useRef } from 'react';
import { attachFiles } from '@/lib/pasteMedia';

/** Put straight after a <textarea>, inside the same wrapper: the picked file is added to that box. */
export default function AttachFile() {
  const input = useRef<HTMLInputElement>(null);
  return <span className="block">
    <button type="button" className="mt-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
      onClick={() => input.current?.click()}>📎 Attach file</button>
    <input ref={input} type="file" multiple hidden onChange={(e) => {
      const box = e.target.closest('span')?.parentElement?.querySelector('textarea');
      if (box) attachFiles(box, Array.from(e.target.files ?? []));
      e.target.value = '';
    }}/>
  </span>;
}
