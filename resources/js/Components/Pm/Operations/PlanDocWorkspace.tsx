import { useEffect, useRef, useState } from 'react';
import PopupForm from './PopupForm';
import { pmApi, type PlanDocument, type PlanDocumentInput } from '../../../lib/pmApi';
import { PLAN_STATUSES, PLAN_TEMPLATE, fullAiPrompt, parsePlanMarkdown, toPlanMarkdown } from '../../../lib/planDoc';
import type { PmBusiness } from '../../../types/pm';

const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500';
const primary = 'rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white';
const secondary = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700';
const blank = (): PlanDocumentInput => ({ title: '', business_id: null, status: 'Draft', summary: '', meta: {}, sections: [] });
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'plan';
const metaOf = (m: PlanDocument['meta']): Record<string, string> => (m && !Array.isArray(m) ? m : {});
const LS_KEY = 'pm.planDocs.github';

function remembered(): { repo: string; branch: string } {
  try { return { repo: '', branch: '', ...JSON.parse(localStorage.getItem(LS_KEY) || '{}') }; } catch { return { repo: '', branch: '' }; }
}

/**
 * Goals, plan and system design as one PLAN.md. Fill the template with an AI (copy the prompt, paste your notes),
 * paste the result back here, edit the fields, then download it or commit it to GitHub.
 */
export default function PlanDocWorkspace() {
  const [items, setItems] = useState<PlanDocument[]>([]);
  const [businesses, setBusinesses] = useState<PmBusiness[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [draft, setDraft] = useState<PlanDocumentInput>(blank());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [popup, setPopup] = useState(false);
  const [formError, setFormError] = useState('');
  const [formNote, setFormNote] = useState('');
  const [raw, setRaw] = useState('');
  const [githubUrl, setGithubUrl] = useState<string | null>(null);
  const [repo, setRepo] = useState(remembered().repo);
  const [branch, setBranch] = useState(remembered().branch);
  const [path, setPath] = useState('');
  const initial = useRef('');

  const show = (data: PlanDocumentInput, url: string | null) => {
    initial.current = JSON.stringify(data);
    setDraft(data); setRaw(''); setFormError(''); setFormNote(''); setNotice(''); setError(''); setGithubUrl(url);
    setPath(`docs/plans/${slug(data.title)}.md`);
    setPopup(true);
  };

  async function load() {
    setLoading(true);
    try {
      const [docs, biz] = await Promise.all([pmApi.planDocuments(), pmApi.businesses()]);
      setItems(docs.data.documents); setBusinesses(biz.data.businesses);
    } catch (e) { setError((e as any)?.response?.data?.message || 'Unable to load plan documents.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  function edit(item: PlanDocument) {
    setSelected(item.id);
    show({ title: item.title, business_id: item.business_id, status: item.status || 'Draft', summary: item.summary || '', meta: metaOf(item.meta), sections: (item.sections || []).map(s => ({ heading: s.heading, body: s.body ?? '' })) }, item.github_url);
  }
  function create() { setSelected(null); show(blank(), null); }
  function set<K extends keyof PlanDocumentInput>(key: K, value: PlanDocumentInput[K]) { setDraft(d => ({ ...d, [key]: value })); }
  function changeSection(i: number, patch: Partial<PlanDocumentInput['sections'][number]>) { set('sections', draft.sections.map((s, j) => j === i ? { ...s, ...patch } : s)); }

  function parseAndFill() {
    if (!raw.trim()) { setFormError('Paste the filled PLAN.md first.'); return; }
    const hasContent = draft.sections.length > 0 || draft.title.trim();
    if (hasContent && !window.confirm('Replace the current fields with the pasted plan?')) return;
    const p = parsePlanMarkdown(raw);
    if (!p.sections.length) { setFormError('No "## " sections found. Paste the whole PLAN.md, headings included.'); return; }
    setDraft(d => ({ ...d, title: p.title, status: p.status, summary: p.summary, meta: p.meta, sections: p.sections }));
    setPath(`docs/plans/${slug(p.title)}.md`);
    setRaw(''); setFormError(''); setFormNote(`Filled ${p.sections.length} sections. Review them, then save.`);
  }

  const markdown = () => toPlanMarkdown(draft);

  async function copy(text: string, what: string) {
    try { await navigator.clipboard.writeText(text); setNotice(`${what} copied.`); setFormNote(`${what} copied.`); }
    catch { setError('Copy failed. Your browser blocked clipboard access.'); }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([markdown()], { type: 'text/markdown;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `${slug(draft.title)}.md`; a.click(); URL.revokeObjectURL(url);
  }

  async function save(): Promise<number | null> {
    if (!draft.title.trim()) { setFormError('Enter a project name.'); return null; }
    if (!draft.sections.length) { setFormError('Add at least one section, or paste a PLAN.md and click Parse & fill.'); return null; }
    setSaving(true); setFormError('');
    try {
      const data = { ...draft, title: draft.title.trim(), sections: draft.sections.filter(s => s.heading.trim()) };
      const response = selected ? await pmApi.updatePlanDocument(selected, data) : await pmApi.createPlanDocument(data);
      const saved = response.data.document;
      setItems(list => selected ? list.map(x => x.id === saved.id ? saved : x) : [saved, ...list]);
      setSelected(saved.id); initial.current = JSON.stringify(draft); setFormNote('Saved.'); setNotice('Plan saved.');
      return saved.id;
    } catch (e) { setFormError((e as any)?.response?.data?.message || 'Unable to save plan.'); return null; }
    finally { setSaving(false); }
  }

  async function push() {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo.trim())) { setFormError('Repo must look like owner/name.'); return; }
    if (!path.trim()) { setFormError('Enter a file path, e.g. docs/PLAN.md.'); return; }
    const id = selected ?? await save();
    if (!id) return;
    setPushing(true); setFormError('');
    try {
      const r = await pmApi.pushPlanDocument(id, { repo: repo.trim(), path: path.trim(), branch: branch.trim() || null, markdown: markdown() });
      try { localStorage.setItem(LS_KEY, JSON.stringify({ repo: repo.trim(), branch: branch.trim() })); } catch { /* storage unavailable */ }
      setGithubUrl(r.data.url); setItems(list => list.map(x => x.id === id ? r.data.document : x));
      setFormNote(branch.trim() ? `Committed to branch ${branch.trim()}. Open a pull request to merge it.` : 'Committed to the default branch.');
    } catch (e) { setFormError((e as any)?.response?.data?.message || 'GitHub push failed.'); }
    finally { setPushing(false); }
  }

  async function remove(item: PlanDocument) {
    if (!window.confirm('Delete this plan document? The file on GitHub is not touched.')) return;
    try { await pmApi.deletePlanDocument(item.id); setItems(list => list.filter(x => x.id !== item.id)); setNotice('Plan deleted.'); }
    catch (e) { setError((e as any)?.response?.data?.message || 'Unable to delete plan.'); }
  }

  const dirty = JSON.stringify(draft) !== initial.current || !!raw;

  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-sm text-slate-600">Goals, plan and system design in one PLAN.md. Copy the AI prompt, paste your notes into your AI, paste the result back here.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondary} onClick={() => void copy(fullAiPrompt(), 'AI prompt + template')}>Copy AI prompt</button>
        <button type="button" className={secondary} onClick={() => void copy(PLAN_TEMPLATE, 'Blank template')}>Copy blank template</button>
        <button type="button" className={primary} onClick={create}>+ New plan doc</button>
      </div>
    </div>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
    {loading ? <p className="py-8 text-center text-sm text-slate-500">Loading…</p> : <section className="rounded-2xl border border-slate-200 bg-white">
      <h3 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">Plan documents ({items.length})</h3>
      {!items.length && <p className="px-4 py-5 text-sm text-slate-500">No plan documents yet.</p>}
      <ul className="divide-y divide-slate-100">{items.map(item => <li key={item.id} className="flex items-center gap-2 px-4 py-2.5">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => edit(item)}><span className="block truncate text-sm font-medium">{item.title}</span><span className="text-xs text-slate-500">{item.status || 'Draft'} · {(item.sections || []).length} sections{item.business?.name ? ` · ${item.business.name}` : ''}</span></button>
        {item.github_url && <a className="text-xs font-medium text-indigo-600" href={item.github_url} target="_blank" rel="noreferrer">GitHub</a>}
        <button type="button" className="text-xs font-medium text-slate-600" onClick={() => edit(item)}>Edit</button>
        <button type="button" className="text-xs text-rose-600" onClick={() => void remove(item)}>Delete</button>
      </li>)}</ul>
    </section>}
    {popup && <PopupForm title={selected ? 'Plan document' : 'New plan document'} dirty={dirty} saving={saving} saveLabel="Save plan" error={formError} onSave={() => void save()} onClose={() => setPopup(false)}
      extra={<><button type="button" className={secondary} onClick={() => void copy(markdown(), 'Markdown')}>Copy .md</button><button type="button" className={secondary} onClick={download}>Download .md</button></>}>
      {/* Enter in a text box must not save and close this long form. */}
      <div className="space-y-4" onKeyDown={e => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') e.preventDefault(); }}>
        {formNote && <p role="status" className="rounded-lg bg-emerald-50 p-2 text-sm text-emerald-700">{formNote}</p>}
        <div className="space-y-2 rounded-xl border border-slate-200 p-3">
          <p className="text-sm font-semibold">Paste the AI-filled PLAN.md</p>
          <textarea className={field + ' font-mono'} rows={5} value={raw} onChange={e => setRaw(e.target.value)} placeholder="Paste everything here, then click Parse & fill. Title, summary, header fields and every ## section are filled in below."/>
          <button type="button" className={secondary} onClick={parseAndFill}>Parse &amp; fill</button>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-medium text-slate-600 sm:col-span-2">Project name<input className={field + ' mt-1'} value={draft.title} onChange={e => set('title', e.target.value)} placeholder="e.g. Customer portal"/></label>
          <label className="text-xs font-medium text-slate-600">Business (optional)<select className={field + ' mt-1'} value={draft.business_id ?? ''} onChange={e => set('business_id', e.target.value ? Number(e.target.value) : null)}><option value="">Not assigned</option>{businesses.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label className="text-xs font-medium text-slate-600">Status<select className={field + ' mt-1'} value={draft.status} onChange={e => set('status', e.target.value)}>{PLAN_STATUSES.map(s => <option key={s}>{s}</option>)}</select></label>
          <label className="text-xs font-medium text-slate-600 sm:col-span-2">One-line summary<input className={field + ' mt-1'} value={draft.summary} onChange={e => set('summary', e.target.value)}/></label>
          {Object.entries(draft.meta).map(([k, v]) => <label key={k} className="text-xs font-medium text-slate-600">{k}<input className={field + ' mt-1'} value={v} onChange={e => set('meta', { ...draft.meta, [k]: e.target.value })}/></label>)}
        </div>
        {draft.sections.map((s, i) => <div key={i} className="space-y-1 rounded-xl border border-slate-200 p-3">
          <div className="flex items-center gap-2"><input className={field + ' font-semibold'} value={s.heading} onChange={e => changeSection(i, { heading: e.target.value })} aria-label="Section heading"/><button type="button" className="text-xs text-rose-600" onClick={() => set('sections', draft.sections.filter((_, j) => j !== i))}>Remove</button></div>
          <textarea className={field + ' font-mono'} rows={Math.min(24, Math.max(4, s.body.split('\n').length + 1))} value={s.body} onChange={e => changeSection(i, { body: e.target.value })} aria-label={`${s.heading} content`}/>
        </div>)}
        <button type="button" className={secondary} onClick={() => set('sections', [...draft.sections, { heading: `${draft.sections.length + 1}. New section`, body: '' }])}>+ Add section</button>
        <div className="space-y-2 rounded-xl border border-slate-200 p-3">
          <p className="text-sm font-semibold">Commit to GitHub</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <input className={field} value={repo} onChange={e => setRepo(e.target.value)} placeholder="owner/repo" aria-label="Repository"/>
            <input className={field} value={path} onChange={e => setPath(e.target.value)} placeholder="docs/PLAN.md" aria-label="File path"/>
            <input className={field} value={branch} onChange={e => setBranch(e.target.value)} placeholder="branch (blank = default)" aria-label="Branch"/>
          </div>
          <p className="text-xs text-slate-500">Creates or updates the file in one commit and never merges. Use a feature branch, then merge the pull request on GitHub. Needs GITHUB_TOKEN with Contents: read &amp; write.</p>
          <div className="flex flex-wrap items-center gap-3"><button type="button" disabled={pushing || saving} className={primary + ' disabled:opacity-50'} onClick={() => void push()}>{pushing ? 'Committing…' : 'Save & commit PLAN.md'}</button>{githubUrl && <a className="text-sm font-medium text-indigo-600" href={githubUrl} target="_blank" rel="noreferrer">Open on GitHub</a>}</div>
        </div>
      </div>
    </PopupForm>}
  </div>;
}
