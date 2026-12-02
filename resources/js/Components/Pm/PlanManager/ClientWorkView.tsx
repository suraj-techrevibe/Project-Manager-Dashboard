import { useState } from 'react';
import { btnPrimary } from '../ui/kit';
import type { ClientRequest, ClientRequestStatus } from '../../../lib/pmPlan';
import { Card, H2, Warn, inputCls, lbl, muted, type Props } from './shared';

const STATUS: { value: ClientRequestStatus; label: string }[] = [
  { value: 'unassessed', label: 'Unassessed' },
  { value: 'estimating', label: 'Estimating' },
  { value: 'capacity_review', label: 'Capacity review' },
  { value: 'proposed', label: 'Proposed' },
  { value: 'approved', label: 'Approved' },
  { value: 'deferred', label: 'Deferred' },
  { value: 'declined', label: 'Declined' },
];
const today = () => new Date().toISOString().slice(0, 10);
const statusLabel = (s: ClientRequestStatus) => STATUS.find((x) => x.value === s)?.label ?? 'Unassessed';

/** Client requests are an intake queue only: they do not reserve staff or create Taskmandu tasks. */
export default function ClientWorkView({ api, ctx }: Props) {
  const [client, setClient] = useState('');
  const [project, setProject] = useState('');
  const [scope, setScope] = useState('');
  const [deadline, setDeadline] = useState('');
  const [urgency, setUrgency] = useState<ClientRequest['urgency']>('normal');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const requests = ctx.doc.requests ?? [];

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
      });
    });
    setClient(''); setProject(''); setScope(''); setDeadline(''); setUrgency('normal'); setNotes(''); setError('');
  };

  const change = (id: number, fn: (request: ClientRequest) => void) => api.update((d) => {
    const request = (d.requests ?? []).find((x) => x.id === id);
    if (request) fn(request);
  });

  return <div className="space-y-4">
    <div><h2 className="text-base font-semibold text-slate-900">Client work intake</h2>
      <p className={muted}>Capture new external work here first. A request does not enter a weekly plan, consume staff capacity or create Taskmandu tasks until it has been assessed and approved.</p></div>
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
    {requests.map((request) => <Card key={request.id}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b className="text-sm text-slate-900">{request.project_name}</b><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">{statusLabel(request.status)}</span><span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">{request.urgency}</span></div>
          <p className="mt-1 text-xs text-slate-600">{request.client_name} · Captured {request.created_at}{request.deadline ? ` · Requested by ${request.deadline}` : ''}</p>
          <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700">{request.scope}</p>
          {request.notes && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-500">Notes: {request.notes}</p>}
        </div>
        <label className={`${lbl} min-w-40`}>Assessment status<select className={`${inputCls} mt-1 block w-full`} value={request.status} onChange={(e) => change(request.id, (x) => { x.status = e.target.value as ClientRequestStatus; })}>{STATUS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3">
        <label className={lbl}>Whole-project estimate (hours)<input type="number" min="0" step="0.5" className={`${inputCls} mt-1 block w-36`} value={request.estimate_hours || ''} placeholder="Not estimated" onChange={(e) => change(request.id, (x) => { x.estimate_hours = Math.max(0, Number(e.target.value) || 0); })} /></label>
        <p className={`${muted} max-w-xl self-end`}>This is the full project estimate only. It is not a weekly allocation and does not count against staff capacity in this intake stage.</p>
      </div>
    </Card>)}
    {!requests.length && <Card><p className="text-sm text-slate-500">No client requests yet. Capture an incoming request above; it will stay separate from your approved weekly plans.</p></Card>}
    <Warn tone="i">Safety rule: changing a request to Approved records the decision only. Taskmandu project/task creation and weekly capacity allocation are deliberately not automatic in this first slice.</Warn>
  </div>;
}
