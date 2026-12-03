import { useState } from 'react';
import { btnPrimary, btnSecondary } from '../ui/kit';
import { fetchCapacity, useCapacityMap, type Capacity } from '../../../lib/pmCapacity';
import { quote, rate, type ClientRequest, type ClientRequestStatus, type Plan, type Staff } from '../../../lib/pmPlan';
import { Card, H2, Warn, inputCls, lbl, muted, type Props } from './shared';

const STATUS: { value: ClientRequestStatus; label: string }[] = [
  { value: 'unassessed', label: 'Unassessed' },
  { value: 'estimating', label: 'Estimating' },
  { value: 'capacity_review', label: 'Capacity review' },
  { value: 'proposed', label: 'Proposed' },
  { value: 'deferred', label: 'Deferred' },
  { value: 'declined', label: 'Declined' },
];
const today = () => new Date().toISOString().slice(0, 10);
const statusLabel = (s: ClientRequestStatus) => s === 'approved' ? 'Approved' : STATUS.find((x) => x.value === s)?.label ?? 'Unassessed';
const priority = (urgency: ClientRequest['urgency']) => urgency === 'urgent' ? 'Critical' : urgency === 'high' ? 'High' : urgency === 'low' ? 'Low' : 'Medium';

export default function ClientWorkView({ api, ctx, go }: Props) {
  const [client, setClient] = useState('');
  const [project, setProject] = useState('');
  const [scope, setScope] = useState('');
  const [deadline, setDeadline] = useState('');
  const [urgency, setUrgency] = useState<ClientRequest['urgency']>('normal');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const requests = ctx.doc.requests ?? [];
  const availablePlans = ctx.doc.plans.filter((p) => p.status !== 'closed');
  const defaultPlan = availablePlans.find((p) => p.start <= ctx.today && p.end >= ctx.today) ?? availablePlans.find((p) => p.status === 'approved') ?? availablePlans[0];

  const add = () => {
    if (!client.trim() || !project.trim() || !scope.trim()) {
      setError('Enter the client name, project name and scope before saving.');
      return;
    }
    api.update((d) => {
      d.requests ??= [];
      d.requests.unshift({
        id: d.nid++, client_name: client.trim(), project_name: project.trim(), scope: scope.trim(),
        deadline, urgency, estimate_hours: 0, status: 'unassessed', notes: notes.trim(), created_at: today(),
        plan_id: defaultPlan?.id ?? null, weekly_allocations: {},
      });
    });
    setClient(''); setProject(''); setScope(''); setDeadline(''); setUrgency('normal'); setNotes(''); setError('');
  };

  const change = (id: number, fn: (request: ClientRequest) => void) => api.update((d) => {
    const request = (d.requests ?? []).find((x) => x.id === id);
    if (request) fn(request);
  });

  const caps = useCapacityMap(ctx, availablePlans.map((p) => ({ from: p.start, to: p.end })));
  type Review = { plan: Plan | null; capacity: { staff: Staff; existing: number; target: number; requested: number; remaining: number; overloaded: boolean; overhead: number; overheadAllowance: number; overheadOver: boolean; assumed: number; missingRate: boolean }[]; total: number; estimatedLaborCost: number; suggestedQuote: number; valid: boolean; loaded: boolean };
  /** Fit check. Used and free hours come from the server (one capacity number for the whole app). */
  const reviewWith = (request: ClientRequest, cap: Capacity | null): Review => {
    const plan = availablePlans.find((p) => p.id === request.plan_id);
    if (!plan) return { plan: null, capacity: [], total: 0, estimatedLaborCost: 0, suggestedQuote: 0, valid: false, loaded: true };
    const capacity = ctx.people.map((staff) => {
      const c = cap?.people[staff.id];
      const existing = c?.used_hours ?? 0, target = c?.target_hours ?? 0;
      const requested = Number(request.weekly_allocations?.[staff.id] ?? 0);
      const overhead = c?.overhead_hours ?? 0, overheadAllowance = c?.overhead_allowance ?? 0;
      return { staff, existing, target, requested, remaining: Math.max(0, target - existing), overloaded: requested > Math.max(0, target - existing), overhead, overheadAllowance, overheadOver: overhead > overheadAllowance, assumed: c?.assumed_count ?? 0, missingRate: requested > 0 && staff.monthly <= 0 };
    });
    const total = capacity.reduce((a, x) => a + x.requested, 0);
    const estimatedLaborCost = request.estimate_hours > 0 && total > 0 ? capacity.reduce((sum, x) => sum + request.estimate_hours * x.requested / total * rate(x.staff), 0) : 0;
    return { plan, capacity, total, estimatedLaborCost, suggestedQuote: quote(ctx, estimatedLaborCost), loaded: !!cap, valid: !!cap && total > 0 && total <= request.estimate_hours && !capacity.some((x) => x.overloaded || x.overheadOver || x.missingRate) };
  };
  const review = (request: ClientRequest): Review => { const plan = availablePlans.find((p) => p.id === request.plan_id); return reviewWith(request, plan ? caps[`${plan.start}|${plan.end}`] ?? null : null); };

  const prepare = (request: ClientRequest) => {
    const r = review(request);
    if (request.status !== 'capacity_review') { setError('Move the request to Capacity review before preparing a proposal.'); return; }
    if (!request.estimate_hours || request.estimate_hours <= 0) { setError('Enter a whole-project estimate before capacity review.'); return; }
    if (!r.plan) { setError('Choose an open weekly plan for this client work.'); return; }
    if (!r.valid) { setError('The weekly allocation must be greater than zero, no greater than the project estimate, fit each assigned person’s remaining capacity, and every allocated staff member must have a cost rate.'); return; }
    change(request.id, (x) => { x.status = 'proposed'; });
    setError('');
  };

  const approve = async (request: ClientRequest) => {
    const plan0 = availablePlans.find((p) => p.id === request.plan_id); const newProjectId = ctx.doc.nid;
    // Re-ask the server so approval is judged on fresh numbers, not what was on screen.
    let fresh: Capacity | null = null; try { if (plan0) fresh = await fetchCapacity(ctx, plan0.start, plan0.end); } catch { fresh = null; }
    const r = reviewWith(request, fresh);
    if (request.status !== 'proposed' || !r.plan || !r.valid) { setError('Recheck the capacity review before approval. Someone would exceed their free hours, or capacity could not be calculated.'); return; }
    api.update((d) => {
      const x = (d.requests ?? []).find((v) => v.id === request.id);
      const plan = d.plans.find((v) => v.id === request.plan_id);
      if (!x || !plan || x.project_id) return;
      const projectId = d.nid++;
      d.projects.push({
        id: projectId, taskmandu_project_id: null, name: x.project_name, client_name: x.client_name, kind: 'client',
        estimate_hours: x.estimate_hours, to: x.client_name, sum: x.scope, terms: x.notes,
        budget: 0, svc: 'Client work', rev: 0, exp: 0, month: '', days: 0,
      });
      x.project_id = projectId;
      x.status = 'approved';
      x.approved_at = new Date().toISOString();
      const totalWeekly = Object.values(x.weekly_allocations ?? {}).reduce((sum, h) => sum + Math.max(0, Number(h) || 0), 0);
      Object.entries(x.weekly_allocations ?? {}).forEach(([staffId, rawHours]) => {
        const weeklyHours = Math.max(0, Number(rawHours) || 0);
        if (!weeklyHours) return;
        const taskId = d.nid++; const wholeProjectShare = totalWeekly ? x.estimate_hours * weeklyHours / totalWeekly : 0;
        d.tasks.push({
          id: taskId, pid: projectId, title: `${x.project_name} — ${ctx.people.find((s) => s.id === staffId)?.name ?? staffId}`,
          desc: x.scope, who: staffId, due: x.deadline || plan.end, pri: priority(x.urgency), st: 'todo', doneOn: '',
          imported: false, tmid: null, remaining_hours: wholeProjectShare, subs: [{ id: d.nid++, phase: 'Build', title: 'Client delivery allocation', hrs: wholeProjectShare, act: '' }],
        });
        plan.tids.push(taskId);
        plan.allocations ??= {};
        plan.allocations[String(taskId)] = weeklyHours;
        if (plan.status === 'approved') {
          plan.changes ??= [];
          plan.changes.push({ id: d.nid++, at: x.approved_at!, task_id: taskId, field: 'included', from: false, to: true, reason: `Approved client request: ${x.client_name}` });
          plan.changes.push({ id: d.nid++, at: x.approved_at!, task_id: taskId, field: 'hours', from: 0, to: weeklyHours, reason: `Approved client request: ${x.client_name}` });
        }
      });
    });
    setError('');
    go({ v: 'pedit', id: request.project_id ?? newProjectId });
  };

  return <div className="space-y-4">
    <div><h2 className="text-base font-semibold text-slate-900">Client work intake</h2>
      <p className={muted}>Capture external work, estimate the whole project, allocate only this week's portion, check each person's capacity, then approve. Approval creates a local PM project and weekly tasks; it does not create Taskmandu tasks automatically.</p></div>
    <Card>
      <H2>Capture a client request</H2>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className={lbl}>Client name<input className={`${inputCls} mt-1 block w-full`} value={client} onChange={(e) => setClient(e.target.value)} placeholder="Company or customer" /></label>
        <label className={lbl}>Project name<input className={`${inputCls} mt-1 block w-full`} value={project} onChange={(e) => setProject(e.target.value)} placeholder="Website redesign" /></label>
        <label className={lbl}>Requested deadline<input type="date" className={`${inputCls} mt-1 block w-full`} value={deadline} onChange={(e) => setDeadline(e.target.value)} /></label>
        <label className={lbl}>Urgency<select className={`${inputCls} mt-1 block w-full`} value={urgency} onChange={(e) => setUrgency(e.target.value as ClientRequest['urgency'])}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
        <label className={`${lbl} sm:col-span-2`}>Scope / what the client needs<textarea className={`${inputCls} mt-1 block w-full`} rows={2} value={scope} onChange={(e) => setScope(e.target.value)} placeholder="Describe the requested work and expected deliverables" /></label>
        <label className={`${lbl} sm:col-span-2 lg:col-span-3`}>Notes<textarea className={`${inputCls} mt-1 block w-full`} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Who requested it, meeting notes, dependencies…" /></label>
      </div>
      {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
      <button type="button" className={`${btnPrimary} mt-3`} onClick={add}>Save request</button>
    </Card>
    <div className="flex items-center justify-between"><H2>Requests ({requests.length})</H2><span className={muted}>Saved automatically with this Plan Manager workspace</span></div>
    {requests.map((request) => {
      const r = review(request);
      return <Card key={request.id}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b className="text-sm text-slate-900">{request.project_name}</b><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">{statusLabel(request.status)}</span><span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">{request.urgency}</span></div>
            <p className="mt-1 text-xs text-slate-600">{request.client_name} · Captured {request.created_at}{request.deadline ? ` · Requested by ${request.deadline}` : ''}</p>
          </div>
          {request.status !== 'approved' && <label className={`${lbl} min-w-40`}>Assessment status<select className={`${inputCls} mt-1 block w-full`} value={request.status} onChange={(e) => { if (e.target.value === 'proposed') { prepare(request); return; } change(request.id, (x) => { x.status = e.target.value as ClientRequestStatus; }); setError(''); }}>{STATUS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></label>}
        </div>
        {request.status !== 'approved' && <div className="mt-3 grid gap-2 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className={lbl}>Client name<input className={`${inputCls} mt-1 block w-full`} value={request.client_name} onChange={(e) => change(request.id, (x) => { x.client_name = e.target.value; })} /></label>
          <label className={lbl}>Project name<input className={`${inputCls} mt-1 block w-full`} value={request.project_name} onChange={(e) => change(request.id, (x) => { x.project_name = e.target.value; })} /></label>
          <label className={lbl}>Requested deadline<input type="date" className={`${inputCls} mt-1 block w-full`} value={request.deadline} onChange={(e) => change(request.id, (x) => { x.deadline = e.target.value; if (x.status === 'proposed') x.status = 'capacity_review'; })} /></label>
          <label className={lbl}>Urgency<select className={`${inputCls} mt-1 block w-full`} value={request.urgency} onChange={(e) => change(request.id, (x) => { x.urgency = e.target.value as ClientRequest['urgency']; if (x.status === 'proposed') x.status = 'capacity_review'; })}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
          <label className={`${lbl} sm:col-span-2 lg:col-span-3`}>Scope<textarea className={`${inputCls} mt-1 block w-full`} rows={2} value={request.scope} onChange={(e) => change(request.id, (x) => { x.scope = e.target.value; x.estimate_hours = 0; x.weekly_allocations = {}; x.status = 'estimating'; })} /></label>
          <label className={`${lbl} sm:col-span-2 lg:col-span-3`}>Notes<textarea className={`${inputCls} mt-1 block w-full`} rows={2} value={request.notes} onChange={(e) => change(request.id, (x) => { x.notes = e.target.value; })} /></label>
        </div>}
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
          <label className={lbl}>Whole-project estimate (hours)<input type="number" min="0" step="0.5" className={`${inputCls} mt-1 block w-36`} value={request.estimate_hours || ''} placeholder="Not estimated" disabled={request.status === 'approved'} onChange={(e) => change(request.id, (x) => { x.estimate_hours = Math.max(0, Number(e.target.value) || 0); if (x.status === 'proposed') x.status = 'capacity_review'; })} /></label>
          {request.status !== 'approved' && <label className={`${lbl} min-w-48`}>Weekly plan<select className={`${inputCls} mt-1 block w-full`} value={request.plan_id ?? ''} onChange={(e) => change(request.id, (x) => { x.plan_id = e.target.value ? Number(e.target.value) : null; if (x.status === 'proposed') x.status = 'capacity_review'; })}><option value="">Choose plan…</option>{availablePlans.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.start} – {p.end} · {p.status}</option>)}</select></label>}
        </div>
        {request.status !== 'approved' && r.plan && <div className="mt-3 rounded-lg border border-slate-200 p-3">
          <H2>Staff capacity review · {r.plan.name}</H2>
          <p className={`${muted} mb-2`}>Set only the hours this request needs in the selected week. The whole-project estimate remains separate. Existing plan allocations and open Taskmandu work are deducted first. To make room, reduce or move lower-priority internal allocations in Plans → Edit (approved-plan changes are logged), choose another week, or add confirmed extra capacity in the plan's availability adjustments.</p>
          <div className="space-y-2">{!r.loaded && <p className={muted}>Calculating free hours…</p>}{r.capacity.map(({ staff, existing, target, requested, remaining, overloaded }) => <div key={staff.id} className="grid grid-cols-[1fr_90px_90px_90px_110px] items-center gap-2 border-t border-slate-100 pt-2 text-sm">
            <b>{staff.name}</b><span className={muted}>Existing {existing.toFixed(1)}h</span><span className={muted}>Free {remaining.toFixed(1)}h</span><span className={muted}>Target {target.toFixed(1)}h</span>
            <label className={lbl}>This week<input type="number" min="0" step="0.5" className={`${inputCls} mt-1 block w-full`} value={requested || ''} placeholder="0" disabled={request.status === 'approved'} onChange={(e) => change(request.id, (x) => { x.weekly_allocations ??= {}; x.weekly_allocations[staff.id] = Math.max(0, Number(e.target.value) || 0); if (x.status === 'proposed') x.status = 'capacity_review'; })} /></label>
            {overloaded && <span className="col-span-full text-xs text-red-700">{staff.name} exceeds remaining task capacity by {(requested - remaining).toFixed(1)}h.</span>}{r.capacity.find((x) => x.staff.id === staff.id)?.overheadOver && <span className="col-span-full text-xs text-red-700">Operational reservations exceed this person's non-task allowance.</span>}{r.capacity.find((x) => x.staff.id === staff.id)?.assumed ? <span className="col-span-full text-xs text-amber-700">{r.capacity.find((x) => x.staff.id === staff.id)?.assumed} existing Taskmandu task(s) have no estimate and are counted as assumed hours.</span> : null}{r.capacity.find((x) => x.staff.id === staff.id)?.missingRate && <span className="col-span-full text-xs text-red-700">Set {staff.name}'s monthly cost in Staff rates before approving this estimate.</span>}
          </div>)}</div>
          <div className="mt-3 grid gap-2 sm:grid-cols-3"><div className="rounded-lg bg-slate-50 p-3"><p className={muted}>Whole-project estimate</p><b>{request.estimate_hours.toFixed(1)}h</b></div><div className="rounded-lg bg-slate-50 p-3"><p className={muted}>Estimated labour cost</p><b>NPR {Math.round(r.estimatedLaborCost).toLocaleString('en-US')}</b></div><div className="rounded-lg bg-slate-50 p-3"><p className={muted}>Suggested quote · {ctx.doc.margin}% margin</p><b>NPR {Math.round(r.suggestedQuote).toLocaleString('en-US')}</b></div></div>
          <p className={`${muted} mt-2`}>Indicative labour-based estimate using the current staff mix and rates. On approval, the whole-project estimate is split across the selected staff in proportion to this week's hours; refine the task/phase breakdown and direct expenses in the project before issuing a client quote.</p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-semibold">Allocated this week: {r.total.toFixed(1)}h / {request.estimate_hours.toFixed(1)}h whole project</span>
            {request.status === 'capacity_review' && <button type="button" className={btnSecondary} onClick={() => prepare(request)}>Prepare proposal</button>}
            {request.status === 'proposed' && <button type="button" className={btnPrimary} onClick={() => approve(request)}>Approve & add to weekly plan</button>}
          </div>
          {request.status === 'proposed' && <Warn tone="i">Capacity was checked when this proposal was prepared. If another plan change has happened since, re-check before approval.</Warn>}
        </div>}
        {request.status === 'approved' && <div className="mt-3 flex flex-wrap items-center gap-2"><Warn tone="i">Approved and added to the weekly plan. Taskmandu publishing is still a separate, explicit action.</Warn>{request.project_id && <button type="button" className={btnSecondary} onClick={() => go({ v: 'pedit', id: request.project_id! })}>Open PM project</button>}</div>}
      </Card>;
    })}
    {!requests.length && <Card><p className="text-sm text-slate-500">No client requests yet. Capture an incoming request above; it will stay separate from your approved weekly plans.</p></Card>}
    {error && <Warn tone="r">{error}</Warn>}
  </div>;
}
