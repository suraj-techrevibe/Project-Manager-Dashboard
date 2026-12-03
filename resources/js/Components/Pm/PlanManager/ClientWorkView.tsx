import { btnSecondary } from '../ui/kit';
import type { ClientRequestStatus } from '../../../lib/pmPlan';
import { Card, H2, Warn, muted, type Props } from './shared';

const LABEL: Record<ClientRequestStatus, string> = {
  unassessed: 'Unassessed', estimating: 'Estimating', capacity_review: 'Capacity review', proposed: 'Proposed', approved: 'Approved', deferred: 'Deferred', declined: 'Declined',
};

/**
 * Client work (read-only). New requests go to Operations > Requests & Ideas, which is the one inbox and
 * has the "Fit into plan" check. Existing requests stay here untouched until they are copied with
 * `php artisan pm:migrate-client-requests`.
 */
export default function ClientWorkView({ ctx, go }: Props) {
  const requests = ctx.doc.requests ?? [];
  return <div className="space-y-4">
    <div><h2 className="text-base font-semibold text-slate-900">Client work (read-only)</h2>
      <p className={muted}>This screen is being retired. Capture and approve every incoming request in Operations → Requests &amp; Ideas, where the Fit into plan panel checks free hours and cost.</p></div>
    <Warn tone="i">To copy these into Requests &amp; Ideas, run <code>php artisan pm:migrate-client-requests</code> (add <code>--dry-run</code> to preview). Nothing here is deleted. Once every request is copied, this tab disappears.</Warn>
    <H2>Requests ({requests.length})</H2>
    {requests.map((r) => <Card key={r.id}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><b className="text-sm text-slate-900">{r.project_name}</b> <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">{LABEL[r.status] ?? r.status}</span>
          <p className="mt-1 text-xs text-slate-600">{r.client_name} · {r.urgency}{r.deadline ? ` · by ${r.deadline}` : ''} · estimate {r.estimate_hours || 0}h</p>
          {r.scope && <p className="mt-1 text-xs text-slate-500">{r.scope}</p>}</div>
        {r.project_id && <button type="button" className={btnSecondary} onClick={() => go({ v: 'pedit', id: r.project_id! })}>Open PM project</button>}
      </div>
    </Card>)}
    {!requests.length && <Card><p className="text-sm text-slate-500">No old client requests.</p></Card>}
  </div>;
}
