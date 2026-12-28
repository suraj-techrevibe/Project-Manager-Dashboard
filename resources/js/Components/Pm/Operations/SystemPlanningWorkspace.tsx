import { useEffect, useState } from 'react';
import { pmApi, type SystemSpecification, type SystemSpecificationInput, type SystemSpecificationItem, type SystemSpecificationReference } from '../../../lib/pmApi';
import type { PmBusiness } from '../../../types/pm';

const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500';
const primary = 'rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white';
const secondary = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700';
const blank = (): SystemSpecificationInput => ({ name: '', business_id: null, system_type: 'admin_dashboard', purpose: '', structure: [], references: [], ideas: [], discussion_notes: '' });

export default function SystemPlanningWorkspace() {
  const [items, setItems] = useState<SystemSpecification[]>([]);
  const [businesses, setBusinesses] = useState<PmBusiness[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [draft, setDraft] = useState<SystemSpecificationInput>(blank());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [idea, setIdea] = useState('');
  const [reference, setReference] = useState<SystemSpecificationReference>({ title: '', url: '', notes: '' });

  async function load() {
    setLoading(true);
    try {
      const [specs, biz] = await Promise.all([pmApi.systemSpecifications(), pmApi.businesses()]);
      setItems(specs.data.specifications); setBusinesses(biz.data.businesses);
    } catch (e) { setError((e as any)?.response?.data?.message || 'Unable to load system planning.'); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  function edit(item: SystemSpecification) {
    setSelected(item.id);
    setDraft({ name: item.name, business_id: item.business_id, system_type: item.system_type, purpose: item.purpose || '', structure: item.structure || [], references: item.references || [], ideas: item.ideas || [], discussion_notes: item.discussion_notes || '' });
    setError(''); setNotice('');
  }
  function create() { setSelected(null); setDraft(blank()); setError(''); setNotice(''); }
  function set<K extends keyof SystemSpecificationInput>(key: K, value: SystemSpecificationInput[K]) { setDraft(d => ({ ...d, [key]: value })); }
  function changeItem(index: number, patch: Partial<SystemSpecificationItem>) { set('structure', draft.structure.map((x, i) => i === index ? { ...x, ...patch } : x)); }
  async function save() {
    if (!draft.name.trim()) { setError('Enter a system name.'); return; }
    setSaving(true); setError('');
    try {
      const data = { ...draft, name: draft.name.trim(), structure: draft.structure.filter(x => x.title.trim()) };
      const response = selected ? await pmApi.updateSystemSpecification(selected, data) : await pmApi.createSystemSpecification(data);
      const saved = response.data.specification;
      setItems(list => selected ? list.map(x => x.id === saved.id ? saved : x) : [saved, ...list]);
      edit(saved); setNotice('Specification saved.');
    } catch (e) { setError((e as any)?.response?.data?.message || 'Unable to save specification.'); }
    finally { setSaving(false); }
  }
  async function remove(item: SystemSpecification) {
    if (!window.confirm('Delete this system specification?')) return;
    try { await pmApi.deleteSystemSpecification(item.id); setItems(list => list.filter(x => x.id !== item.id)); if (selected === item.id) create(); setNotice('Specification deleted.'); }
    catch (e) { setError((e as any)?.response?.data?.message || 'Unable to delete specification.'); }
  }
  function exportSpec() {
    const type = draft.system_type === 'admin_dashboard' ? 'ADMIN DASHBOARD' : 'WEBSITE';
    const lines = [draft.name, type, '', 'PURPOSE', draft.purpose || '', '', draft.system_type === 'admin_dashboard' ? 'SIDEBAR ITEMS / SCREENS' : 'PAGES / SECTIONS'];
    draft.structure.forEach((x, i) => lines.push(`${i + 1}. ${x.title}`, x.description || '', x.requirements || '', ''));
    lines.push('REFERENCE URLS', ...draft.references.map(x => `- ${x.title || x.url}: ${x.url} ${x.notes || ''}`), '', 'IDEAS', ...draft.ideas.map(x => `- ${x}`), '', 'DISCUSSION NOTES', draft.discussion_notes || '');
    const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `${draft.name || 'system-specification'}.txt`; a.click(); URL.revokeObjectURL(url);
  }

  return <div className="space-y-4">
    <section className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-xs font-bold uppercase tracking-wider text-indigo-600">Independent planning workspace</p><h2 className="mt-1 text-xl font-semibold text-slate-950">Define what needs to be built</h2><p className="mt-1 max-w-3xl text-sm text-slate-600">Capture the system structure, screen or page requirements, ideas, references and decisions. Actual development assignment and QA remain separate.</p></div>
        <button className={primary} onClick={create}>+ New system</button>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 p-3"><b className="text-sm">Admin dashboard</b><p className="mt-1 text-xs text-slate-500">Sidebar items, screens, functions, data, roles and actions.</p></div>
        <div className="rounded-xl border border-slate-200 p-3"><b className="text-sm">Website</b><p className="mt-1 text-xs text-slate-500">Pages, sections, content, forms, calls to action and integrations.</p></div>
      </div>
    </section>
    {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
    {loading ? <p className="py-8 text-center text-sm text-slate-500">Loading…</p> : <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="rounded-xl border border-slate-200 bg-white p-3">
        <h3 className="px-2 pb-2 text-sm font-semibold">Planned systems ({items.length})</h3>
        {items.map(item => <div key={item.id} className={`mb-1 flex items-center gap-1 rounded-lg ${selected === item.id ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}>
          <button className="min-w-0 flex-1 px-2 py-2 text-left" onClick={() => edit(item)}><span className="block truncate text-sm font-medium">{item.name}</span><span className="text-xs text-slate-500">{item.system_type === 'website' ? 'Website' : 'Admin dashboard'}</span></button>
          <button className="px-2 text-xs text-rose-600" title="Delete" onClick={() => void remove(item)}>Delete</button>
        </div>)}
        {!items.length && <p className="px-2 py-4 text-xs text-slate-500">No systems planned yet. Create the first one.</p>}
      </aside>
      <main className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-lg font-semibold">{selected ? 'System specification' : 'Create a system specification'}</h3><div className="flex gap-2"><button className={secondary} onClick={exportSpec}>Export .txt</button><button className={primary} disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : 'Save specification'}</button></div></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-medium text-slate-600">System name<input className={field + ' mt-1'} value={draft.name} onChange={e => set('name', e.target.value)} placeholder="e.g. Customer portal"/></label>
          <label className="text-xs font-medium text-slate-600">Business (optional)<select className={field + ' mt-1'} value={draft.business_id ?? ''} onChange={e => set('business_id', e.target.value ? Number(e.target.value) : null)}><option value="">Not assigned</option>{businesses.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label className="text-xs font-medium text-slate-600">System type<select className={field + ' mt-1'} value={draft.system_type} onChange={e => { set('system_type', e.target.value as SystemSpecificationInput['system_type']); set('structure', []); }}><option value="admin_dashboard">Admin dashboard</option><option value="website">Website</option></select></label>
          <label className="text-xs font-medium text-slate-600 sm:col-span-2">Purpose / expected outcome<textarea className={field + ' mt-1'} rows={3} value={draft.purpose || ''} onChange={e => set('purpose', e.target.value)} placeholder="What is this system for? Who will use it?"/></label>
        </div>
        <section className="mt-6 border-t border-slate-100 pt-4">
          <div className="flex items-center justify-between gap-2"><div><h4 className="font-semibold">{draft.system_type === 'admin_dashboard' ? 'Sidebar items and screens' : 'Website pages and sections'}</h4><p className="text-xs text-slate-500">Add each navigation item or page, then describe what it must contain and do.</p></div><button className={secondary} onClick={() => set('structure', [...draft.structure, { title: '', description: '', requirements: '' }])}>+ Add {draft.system_type === 'website' ? 'page' : 'screen'}</button></div>
          <div className="mt-3 space-y-3">{draft.structure.map((item, index) => <div key={index} className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center justify-between"><b className="text-sm">{draft.system_type === 'website' ? 'Page' : 'Sidebar / screen'} {index + 1}</b><button className="text-xs text-rose-600" onClick={() => set('structure', draft.structure.filter((_, i) => i !== index))}>Remove</button></div>
            <input className={field + ' mt-2'} value={item.title} onChange={e => changeItem(index, { title: e.target.value })} placeholder={draft.system_type === 'website' ? 'Page name, e.g. Services' : 'Navigation item, e.g. Customers'}/>
            <textarea className={field + ' mt-2'} rows={2} value={item.description || ''} onChange={e => changeItem(index, { description: e.target.value })} placeholder="What should users see on this page or screen?"/>
            <textarea className={field + ' mt-2'} rows={3} value={item.requirements || ''} onChange={e => changeItem(index, { requirements: e.target.value })} placeholder="Required functions, fields, actions, permissions, content, validations, integrations…"/>
          </div>)}</div>
        </section>
        <section className="mt-6 border-t border-slate-100 pt-4">
          <h4 className="font-semibold">Ideas and additional requirements</h4><div className="mt-2 flex gap-2"><input className={field} value={idea} onChange={e => setIdea(e.target.value)} placeholder="Add an idea or requirement"/><button className={secondary} onClick={() => { if (idea.trim()) { set('ideas', [...draft.ideas, idea.trim()]); setIdea(''); } }}>Add</button></div>
          <ul className="mt-2 space-y-1">{draft.ideas.map((x, i) => <li key={i} className="flex justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">{x}<button className="text-xs text-rose-600" onClick={() => set('ideas', draft.ideas.filter((_, n) => n !== i))}>Remove</button></li>)}</ul>
        </section>
        <section className="mt-6 border-t border-slate-100 pt-4">
          <h4 className="font-semibold">Reference websites and inspiration</h4><div className="mt-2 grid gap-2 sm:grid-cols-2"><input className={field} placeholder="Reference title" value={reference.title || ''} onChange={e => setReference((r: SystemSpecificationReference) => ({ ...r, title: e.target.value }))}/><input className={field} placeholder="https://example.com" value={reference.url} onChange={e => setReference((r: SystemSpecificationReference) => ({ ...r, url: e.target.value }))}/></div><textarea className={field + ' mt-2'} rows={2} placeholder="What should we learn from this reference?" value={reference.notes || ''} onChange={e => setReference((r: SystemSpecificationReference) => ({ ...r, notes: e.target.value }))}/><button className={secondary + ' mt-2'} onClick={() => { if (reference.url.trim()) { set('references', [...draft.references, reference]); setReference({ title: '', url: '', notes: '' }); } }}>+ Add reference</button>
          <ul className="mt-2 space-y-2">{draft.references.map((r: SystemSpecificationReference, i: number) => <li key={i} className="rounded-lg bg-slate-50 p-2 text-sm"><div className="flex justify-between gap-2"><a className="break-all text-indigo-700 underline" href={r.url} target="_blank" rel="noreferrer">{r.title || r.url}</a><button className="text-xs text-rose-600" onClick={() => set('references', draft.references.filter((_: SystemSpecificationReference, n: number) => n !== i))}>Remove</button></div>{r.notes && <p className="mt-1 text-xs text-slate-500">{r.notes}</p>}</li>)}</ul>
        </section>
        <section className="mt-6 border-t border-slate-100 pt-4"><h4 className="font-semibold">Discussion notes and decisions</h4><textarea className={field + ' mt-2'} rows={5} value={draft.discussion_notes || ''} onChange={e => set('discussion_notes', e.target.value)} placeholder="Meeting notes, requirements discussions, decisions, questions to clarify…"/></section>
        <p className="mt-4 text-xs text-slate-500">This workspace records the specification only. It does not create developer tasks, milestones, approvals or delivery status.</p>
      </main>
    </div>}
  </div>;
}
