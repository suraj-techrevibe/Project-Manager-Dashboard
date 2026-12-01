import { useEffect, useState } from 'react';
import { pmApi } from '../../lib/pmApi';
import type { Employee, Project, ProjectPlan, ProjectPlanInput, ProjectPlanWorkItem } from '../../types/pm';

type Props = {
  projects: Project[];
  employees: Employee[];
  editableWeek: boolean;
  onAddToWeek: (item: ProjectPlanWorkItem, planId: number, businessProjectId: string, businessProjectName: string, assigneeEmployeeId: string) => void;
};

const categories = ['Requirements', 'Planning', 'Meetings', 'Design', 'Development', 'Coordination', 'QA', 'Testing', 'Revisions', 'Deployment', 'Follow-up', 'Other'] as const;
const box = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm';
const blankItem = (): ProjectPlanWorkItem => ({ uid: `work-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, title: '', category: 'Development', assignee: 'member1', estimate_hours: 1, notes: '' });
const initialRates = { member1_id: '', member2_id: '', member1_monthly: 20000, member2_monthly: 20000, self_monthly: 30000, working_days: 26, hours_per_day: 6 };

function money(value: number) {
  return 'NPR ' + Math.round(value).toLocaleString('en-IN');
}

function statusText(status: ProjectPlan['status']) {
  return ({ draft: 'Draft', submitted_for_approval: 'Awaiting boss approval', changes_requested: 'Changes requested', approved: 'Approved' } as Record<string, string>)[status] ?? status;
}

export default function ProjectPlanningWorkspace({ projects, employees, editableWeek, onAddToWeek }: Props) {
  const [plans, setPlans] = useState<ProjectPlan[]>([]);
  const [addedItems, setAddedItems] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState<ProjectPlanInput>({
    title: '', business_project_id: '', business_project_name: '', brief: '', start_date: '', target_date: '',
    work_items: [blankItem()], rates: { ...initialRates }, contingency_percent: 10,
  });
  const [status, setStatus] = useState<ProjectPlan['status']>('draft');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const rates = draft.rates as typeof initialRates;
  const hoursPerMonth = Math.max(1, Number(rates.working_days) * Number(rates.hours_per_day));
  const hourly = {
    member1: Number(rates.member1_monthly || 0) / hoursPerMonth,
    member2: Number(rates.member2_monthly || 0) / hoursPerMonth,
    self: Number(rates.self_monthly || 0) / hoursPerMonth,
  };
  const costFor = (item: ProjectPlanWorkItem) => (Number(item.estimate_hours) || 0) * (hourly[item.assignee] ?? 0);
  const totalHours = draft.work_items.reduce((sum, item) => sum + (Number(item.estimate_hours) || 0), 0);
  const labour = draft.work_items.reduce((sum, item) => sum + costFor(item), 0);
  const contingency = labour * (Number(draft.contingency_percent) || 0) / 100;
  const budget = labour + contingency;
  const deliveryHours = draft.work_items.filter(item => ['Design', 'Development', 'Deployment'].includes(item.category)).reduce((sum, item) => sum + Number(item.estimate_hours || 0), 0);
  const employeeName = (id: string) => employees.find(e => e.employeeId === id || e.id === id)?.name ?? 'Choose team member';

  async function refresh(preferId?: number) {
    const { data } = await pmApi.projectPlans();
    setPlans(data.plans);
    const id = preferId ?? selectedId;
    if (id) {
      const found = data.plans.find(p => p.id === id);
      if (found) loadPlan(found);
    }
  }

  function loadPlan(plan: ProjectPlan) {
    setSelectedId(plan.id);
    setAddedItems([]);
    setStatus(plan.status);
    setFeedback(plan.boss_feedback ?? '');
    setDraft({
      title: plan.title, business_project_id: plan.business_project_id, business_project_name: plan.business_project_name,
      brief: plan.brief ?? '', start_date: plan.start_date ?? '', target_date: plan.target_date ?? '',
      work_items: plan.work_items.length ? plan.work_items : [blankItem()],
      rates: { ...initialRates, ...(plan.rates as typeof initialRates) },
      contingency_percent: plan.contingency_percent,
    });
    setError(''); setNotice('');
  }

  useEffect(() => { refresh().catch(() => setError('Could not load project plans.')); }, []);

  function updateItem(uid: string, patch: Partial<ProjectPlanWorkItem>) {
    setDraft(current => ({ ...current, work_items: current.work_items.map(item => item.uid === uid ? { ...item, ...patch } : item) }));
  }

  function selectBusiness(id: string) {
    const project = projects.find(p => p._id === id);
    setDraft(current => ({ ...current, business_project_id: id, business_project_name: project?.name ?? '' }));
  }

  function suggestSupport() {
    if (draft.work_items.some(item => ['Planning', 'Meetings', 'Coordination', 'QA', 'Testing', 'Revisions', 'Follow-up'].includes(item.category))) {
      setNotice('Supporting activities already exist. Edit those estimates instead of adding duplicates.');
      return;
    }
    const factor = Math.max(1, deliveryHours);
    const suggestions: Array<[ProjectPlanWorkItem['category'], string, number]> = [
      ['Planning', 'Project planning and requirements', 0.08],
      ['Meetings', 'Project and review meetings', 0.05],
      ['Coordination', 'Team coordination and follow-ups', 0.10],
      ['QA', 'Quality assurance and review', 0.15],
      ['Testing', 'Functional and regression testing', 0.10],
      ['Revisions', 'Corrections and revisions', 0.08],
      ['Follow-up', 'Deployment follow-up and handover', 0.05],
    ];
    const rows = suggestions.map(([category, title, ratio]) => ({ ...blankItem(), category, title, assignee: 'self' as const, estimate_hours: Math.max(0.5, Math.ceil(factor * ratio * 2) / 2), notes: 'Suggested estimate — review and adjust' }));
    setDraft(current => ({ ...current, work_items: [...current.work_items.filter(item => item.title.trim()), ...rows] }));
    setNotice('Suggested supporting hours added. These are starting estimates, not fixed rules — review and adjust them.');
  }

  async function save() {
    if (!draft.title.trim() || !draft.business_project_id || !draft.work_items.length || draft.work_items.some(item => !item.title.trim() || !item.assignee || Number(item.estimate_hours) < 0)) {
      setError('Enter a project title, business, and complete every work item before saving.'); return;
    }
    if (draft.work_items.some(item => item.assignee === 'member1' && !rates.member1_id || item.assignee === 'member2' && !rates.member2_id)) {
      setError('Choose the Taskmandu employee for each team member before saving the estimate.'); return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const response = selectedId
        ? await pmApi.updateProjectPlan(selectedId, draft)
        : await pmApi.createProjectPlan(draft);
      loadPlan(response.data.plan);
      await refresh(response.data.plan.id);
      setNotice('Project plan saved.');
    } catch (e: any) {
      setError(e?.response?.data?.message ?? 'Could not save the project plan.');
    } finally { setBusy(false); }
  }

  async function transition(action: 'submit' | 'approve' | 'changes') {
    if (!selectedId) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const response = action === 'submit'
        ? await pmApi.submitProjectPlan(selectedId)
        : action === 'approve'
          ? await pmApi.approveProjectPlan(selectedId, feedback)
          : await pmApi.requestProjectPlanChanges(selectedId, feedback);
      loadPlan(response.data.plan);
      await refresh(response.data.plan.id);
      setNotice(action === 'submit' ? 'Project estimate submitted for boss approval.' : action === 'approve' ? 'Project budget approved.' : 'Project plan returned for changes.');
    } catch (e: any) {
      setError(e?.response?.data?.message ?? 'Could not update project approval.');
    } finally { setBusy(false); }
  }

  const editable = !selectedId || status === 'draft' || status === 'changes_requested';
  const memberOptions = [
    { value: 'member1', label: rates.member1_id ? employeeName(rates.member1_id) : 'Member 1 (choose below)' },
    { value: 'member2', label: rates.member2_id ? employeeName(rates.member2_id) : 'Member 2 (choose below)' },
    { value: 'self', label: 'Me (planning / coordination)' },
  ];

  return <section className="rounded-xl border border-indigo-200 bg-white p-4 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="text-sm font-semibold text-slate-900">Project planning & cost estimate</h2><p className="text-xs text-slate-500">Create a project plan first; weekly assignment remains the execution schedule.</p></div>
      <div className="flex gap-2">
        <select className={box + ' max-w-[220px]'} value={selectedId ?? ''} onChange={e => { const p = plans.find(x => x.id === Number(e.target.value)); if (p) loadPlan(p); else { setSelectedId(null); setStatus('draft'); setDraft({ title:'', business_project_id:'', business_project_name:'', brief:'', start_date:'', target_date:'', work_items:[blankItem()], rates:{...initialRates}, contingency_percent:10 }); } }}>
          <option value="">New project plan…</option>
          {plans.map(p => <option key={p.id} value={p.id}>{p.title} · {statusText(p.status)}</option>)}
        </select>
        <button type="button" className="rounded-lg border px-3 py-2 text-xs" onClick={() => { setSelectedId(null); setStatus('draft'); setDraft({ title:'', business_project_id:'', business_project_name:'', brief:'', start_date:'', target_date:'', work_items:[blankItem()], rates:{...initialRates}, contingency_percent:10 }); }}>+ New</button>
      </div>
    </div>
    <div className="mt-3 grid gap-3 md:grid-cols-2">
      <label className="text-xs font-medium text-slate-600">Project name<input className={box + ' mt-1'} disabled={!editable} value={draft.title} onChange={e=>setDraft(v=>({...v,title:e.target.value}))} placeholder="e.g. Customer management feature"/></label>
      <label className="text-xs font-medium text-slate-600">Business (Taskmandu project)<select className={box + ' mt-1'} disabled={!editable} value={draft.business_project_id} onChange={e=>selectBusiness(e.target.value)}><option value="">Choose business…</option>{projects.slice().sort((a,b)=>a.name.localeCompare(b.name)).map(p=><option key={p._id} value={p._id}>{p.name}</option>)}</select></label>
      <label className="text-xs font-medium text-slate-600">Planned start<input type="date" className={box + ' mt-1'} disabled={!editable} value={draft.start_date} onChange={e=>setDraft(v=>({...v,start_date:e.target.value}))}/></label>
      <label className="text-xs font-medium text-slate-600">Target completion<input type="date" className={box + ' mt-1'} disabled={!editable} value={draft.target_date} onChange={e=>setDraft(v=>({...v,target_date:e.target.value}))}/></label>
    </div>
    <label className="mt-3 block text-xs font-medium text-slate-600">Business request / project scope<textarea rows={2} className={box + ' mt-1'} disabled={!editable} value={draft.brief} onChange={e=>setDraft(v=>({...v,brief:e.target.value}))} placeholder="What did the business ask for? What does successful completion mean?"/></label>
    <div className="mt-4 rounded-lg bg-slate-50 p-3">
      <h3 className="text-xs font-semibold text-slate-800">Team cost settings</h3>
      <p className="mt-1 text-[11px] text-slate-500">Salary-based internal labour cost. Configure which Taskmandu staff are Member 1 and Member 2. Your own planning time is included separately.</p>
      <div className="mt-2 grid gap-2 md:grid-cols-2">
        <label className="text-xs text-slate-600">Member 1<select className={box + ' mt-1'} disabled={!editable} value={rates.member1_id} onChange={e=>setDraft(v=>({...v,rates:{...v.rates,member1_id:e.target.value}}))}><option value="">Choose employee…</option>{employees.map(e=><option key={e.employeeId} value={e.employeeId}>{e.name}</option>)}</select></label>
        <label className="text-xs text-slate-600">Member 2<select className={box + ' mt-1'} disabled={!editable} value={rates.member2_id} onChange={e=>setDraft(v=>({...v,rates:{...v.rates,member2_id:e.target.value}}))}><option value="">Choose employee…</option>{employees.map(e=><option key={e.employeeId} value={e.employeeId}>{e.name}</option>)}</select></label>
        <label className="text-xs text-slate-600">Member 1 monthly salary<input type="number" className={box + ' mt-1'} disabled={!editable} value={rates.member1_monthly} onChange={e=>setDraft(v=>({...v,rates:{...v.rates,member1_monthly:Number(e.target.value)}}))}/></label>
        <label className="text-xs text-slate-600">Member 2 monthly salary<input type="number" className={box + ' mt-1'} disabled={!editable} value={rates.member2_monthly} onChange={e=>setDraft(v=>({...v,rates:{...v.rates,member2_monthly:Number(e.target.value)}}))}/></label>
        <label className="text-xs text-slate-600">Your monthly cost<input type="number" className={box + ' mt-1'} disabled={!editable} value={rates.self_monthly} onChange={e=>setDraft(v=>({...v,rates:{...v.rates,self_monthly:Number(e.target.value)}}))}/></label>
        <div className="grid grid-cols-2 gap-2"><label className="text-xs text-slate-600">Working days/month<input type="number" className={box + ' mt-1'} disabled={!editable} value={rates.working_days} onChange={e=>setDraft(v=>({...v,rates:{...v.rates,working_days:Number(e.target.value)}}))}/></label><label className="text-xs text-slate-600">Hours/day<input type="number" className={box + ' mt-1'} disabled={!editable} value={rates.hours_per_day} onChange={e=>setDraft(v=>({...v,rates:{...v.rates,hours_per_day:Number(e.target.value)}}))}/></label></div>
      </div>
      <p className="mt-2 text-[11px] text-slate-600">Hourly rates: Member 1 {money(hourly.member1)}/h · Member 2 {money(hourly.member2)}/h · You {money(hourly.self)}/h</p>
    </div>
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
      <div><h3 className="text-xs font-semibold text-slate-800">Project work breakdown</h3><p className="text-[11px] text-slate-500">Include delivery tasks and the supporting work required to finish the project.</p></div>
      {editable && <div className="flex flex-wrap gap-2"><button type="button" className="rounded-lg border px-2.5 py-1.5 text-xs" onClick={suggestSupport}>Suggest supporting hours</button><button type="button" className="rounded-lg border px-2.5 py-1.5 text-xs" onClick={()=>setDraft(v=>({...v,work_items:[...v.work_items,blankItem()]}))}>+ Add work item</button></div>}
    </div>
    <div className="mt-2 space-y-2">
      {draft.work_items.map(item => <div key={item.uid} className="rounded-lg border border-slate-200 p-2">
        <div className="grid gap-2 md:grid-cols-[minmax(0,1.5fr)_minmax(130px,1fr)_minmax(140px,1fr)_90px]">
          <input className={box} disabled={!editable} value={item.title} placeholder="Work item" onChange={e=>updateItem(item.uid,{title:e.target.value})}/>
          <select className={box} disabled={!editable} value={item.category} onChange={e=>updateItem(item.uid,{category:e.target.value as ProjectPlanWorkItem['category']})}>{categories.map(c=><option key={c}>{c}</option>)}</select>
          <select className={box} disabled={!editable} value={item.assignee} onChange={e=>updateItem(item.uid,{assignee:e.target.value as ProjectPlanWorkItem['assignee']})}>{memberOptions.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>
          <input type="number" min="0" step="0.5" className={box} disabled={!editable} value={item.estimate_hours} onChange={e=>updateItem(item.uid,{estimate_hours:Number(e.target.value)})}/>
        </div>
        <div className="mt-1 flex items-center justify-between gap-2"><span className="text-[11px] text-slate-500">{item.category} · {item.estimate_hours}h · {money(costFor(item))}</span>{editable && <button type="button" className="text-[11px] text-red-600" onClick={()=>setDraft(v=>({...v,work_items:v.work_items.filter(w=>w.uid!==item.uid)}))}>Remove</button>}</div>
        {item.notes && <p className="text-[11px] text-amber-700">{item.notes}</p>}
        {status === 'approved' && item.assignee !== 'self' && <button type="button" className="mt-2 rounded-md bg-indigo-600 px-2.5 py-1.5 text-xs text-white disabled:opacity-50" disabled={!editableWeek || addedItems.includes(item.uid) || !(item.assignee === 'member1' ? rates.member1_id : rates.member2_id)} onClick={()=>{ onAddToWeek(item, selectedId!, draft.business_project_id, draft.business_project_name, item.assignee === 'member1' ? rates.member1_id : rates.member2_id); setAddedItems(current => [...current, item.uid]); }}>{addedItems.includes(item.uid) ? 'Added to this week' : "Add to this week's assignments"}</button>}
      </div>)}
    </div>
    <div className="mt-4 rounded-lg border border-indigo-100 bg-indigo-50/50 p-3">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div><p className="text-[11px] text-slate-500">Estimated effort</p><p className="text-lg font-semibold">{totalHours}h</p></div>
        <div><p className="text-[11px] text-slate-500">Labour cost</p><p className="text-lg font-semibold">{money(labour)}</p></div>
        <div><p className="text-[11px] text-slate-500">Contingency %</p><input type="number" min="0" max="100" className={box} disabled={!editable} value={draft.contingency_percent} onChange={e=>setDraft(v=>({...v,contingency_percent:Number(e.target.value)}))}/></div>
        <div><p className="text-[11px] text-slate-500">Total proposed budget</p><p className="text-lg font-bold text-indigo-800">{money(budget)}</p></div>
      </div>
      <p className="mt-2 text-[11px] text-slate-600">Contingency amount: {money(contingency)}. This is a planning allowance, not additional staff salary, and can be set to zero.</p>
    </div>
    {error && <p role="alert" className="mt-3 rounded-md bg-red-50 p-2 text-xs text-red-700">{error}</p>}
    {notice && <p role="status" className="mt-3 rounded-md bg-green-50 p-2 text-xs text-green-700">{notice}</p>}
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
      <span className="text-xs text-slate-500">{selectedId ? `Project #${selectedId} · ${statusText(status)}` : 'New project plan · Draft'}</span>
      <div className="flex flex-wrap gap-2">
        {editable && <button type="button" disabled={busy} className="rounded-lg border px-3 py-2 text-xs font-medium disabled:opacity-50" onClick={()=>void save()}>{busy?'Saving…':'Save project plan'}</button>}
        {selectedId && editable && <button type="button" disabled={busy} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white disabled:opacity-50" onClick={()=>void transition('submit')}>{busy?'Working…':'Submit budget for boss approval'}</button>}
        {status === 'submitted_for_approval' && <><button type="button" disabled={busy} className="rounded-lg bg-green-600 px-3 py-2 text-xs text-white disabled:opacity-50" onClick={()=>void transition('approve')}>Approve project budget</button><button type="button" disabled={busy} className="rounded-lg border px-3 py-2 text-xs disabled:opacity-50" onClick={()=>void transition('changes')}>Request changes</button></>}
      </div>
    </div>
    {status === 'submitted_for_approval' && <label className="mt-2 block text-xs text-slate-600">Boss feedback / approval note<textarea rows={2} className={box+' mt-1'} value={feedback} onChange={e=>setFeedback(e.target.value)} placeholder="Optional approval note, or required reason when requesting changes"/></label>}
    {status === 'changes_requested' && <p className="mt-2 text-xs text-amber-700">Boss feedback: {feedback || 'Changes requested. Edit the plan and resubmit.'}</p>}
    {status === 'approved' && <p className="mt-2 text-xs text-green-700">Budget approved. You can now add approved team work items to the existing weekly assignment schedule.</p>}
  </section>;
}
