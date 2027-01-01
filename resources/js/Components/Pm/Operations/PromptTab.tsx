import { useState } from 'react';
import { GOAL_PROMPT } from '../../../lib/goalPrompt';

export default function PromptTab() {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(GOAL_PROMPT).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 2000); }).catch(() => window.alert('Select the text and copy it.'));

  return <div className="space-y-3">
    <p className="text-sm text-slate-600">Copy this into Claude, fill in the first five lines, then paste the reply into Goals &amp; plans → Import from template.</p>
    <button type="button" onClick={() => void copy()} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700">{copied ? 'Copied' : 'Copy prompt'}</button>
    <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-800">{GOAL_PROMPT}</pre>
  </div>;
}
