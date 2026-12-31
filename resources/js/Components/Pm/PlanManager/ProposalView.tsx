import { btnPrimary, btnSecondary } from '../ui/kit';
import { PHASES, PHASE_COLOR, cost, dn, hours, hr, money, num, person, quote, shown } from '../../../lib/pmPlan';
import { Bar, Card, Table, Warn, muted, td, th, type Props } from './shared';

/** The page you print or save as PDF for your boss. */
export default function ProposalView({ ctx, go, id }: Props & { id: number }) {
  const pr = ctx.doc.projects.find((p) => p.id === id); if (!pr) return <Warn>This project no longer exists.</Warn>;
  // A proposal prices work that still needs approval: backlog only. Anything planned, assigned, started or done is already approved.
  const ts = ctx.doc.tasks.filter((t) => t.pid === pr.id && shown(ctx, t) === 'backlog');
  const approved = ctx.doc.tasks.filter((t) => t.pid === pr.id && !['backlog', 'cancelled', 'archived'].includes(shown(ctx, t))).length;
  const h = ts.reduce((a, t) => a + hours(t), 0), c = ts.reduce((a, t) => a + cost(ctx, t), 0), expenses = num(pr.exp), m = ctx.doc.margin, qt = quote(ctx, c + expenses);
  const ph: Record<string, number> = {}, st: Record<string, number> = {};
  ts.forEach((t) => { t.subs.forEach((u) => { ph[u.phase] = (ph[u.phase] ?? 0) + num(u.hrs); }); st[t.who] = (st[t.who] ?? 0) + hours(t); });
  const dd = ts.map((t) => t.due).filter(Boolean).sort();
  const Hd = ({ n, t }: { n: number; t: string }) => <h2 className="mb-2 mt-6 text-base font-semibold text-slate-900">{n}. {t}</h2>;
  return <div className="min-w-0 space-y-4">
    <div className="flex flex-wrap gap-2 print:hidden"><button type="button" className={btnSecondary} onClick={() => go({ v: 'projects' })}>‹ Projects</button><button type="button" className={btnSecondary} onClick={() => go({ v: 'pedit', id: pr.id })}>Edit project</button><button type="button" className={btnPrimary} onClick={() => window.print()}>Print or save as PDF</button></div>
    <p className="text-xs text-slate-500 print:hidden">This proposal lists backlog tasks only, the work that still needs approval.{approved > 0 ? ` ${approved} task${approved === 1 ? ' is' : 's are'} already planned or in progress and not included.` : ''}</p>
    <Card><p className="text-xs font-bold uppercase tracking-widest text-indigo-600">Proposal</p><h1 className="text-2xl font-semibold text-slate-900">{pr.name}</h1>
      {pr.client_name && <p className="text-sm font-medium text-slate-700">Client: {pr.client_name}</p>}
      {pr.estimate_hours ? <p className={muted}>Whole-project estimate: {hr(pr.estimate_hours)}</p> : null}
      <p className={muted}>Prepared for {pr.to || 'Management'} · {new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
      <Hd n={1} t="Overview" /><p className="text-sm">{pr.sum || <span className={muted}>Add a summary in Edit project.</span>}</p>
      <Hd n={2} t="Scope of work" /><Table><thead><tr><th className={th}>Task</th><th className={th}>Due</th><th className={`${th} text-right`}>Hours</th></tr></thead><tbody>
        {ts.flatMap((t) => [<tr key={t.id} className="font-semibold"><td className={td}>{t.title || 'Untitled'}{t.desc && <div className="text-xs font-normal text-slate-500">{t.desc}</div>}</td><td className={td}>{dn(t.due)}</td><td className={`${td} text-right`}>{hr(hours(t))}</td></tr>,
          ...t.subs.map((u) => <tr key={`${t.id}-${u.id}`} className="text-xs text-slate-500"><td className={`${td} pl-7`}>{u.phase}: {u.title}</td><td className={td} /><td className={`${td} text-right`}>{hr(num(u.hrs))}</td></tr>)])}
        <tr className="font-bold"><td className={td} colSpan={2}>Total</td><td className={`${td} text-right`}>{hr(h)}</td></tr></tbody></Table>
      <Hd n={3} t="Timeline" /><p className="text-sm">{dd.length ? `First task due ${dn(dd[0])}, last task due ${dn(dd[dd.length - 1])}.` : 'No tasks yet.'}</p>
      <Hd n={4} t="Effort and team" />{PHASES.filter((p) => ph[p]).map((p) => <div key={p} className="grid grid-cols-[1fr_80px_60px_1fr] items-center gap-2 border-t border-slate-100 py-1.5 text-sm"><span><i className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: PHASE_COLOR[p] }} />{p}</span><span>{hr(ph[p])}</span><span>{h ? Math.round(ph[p] / h * 100) : 0}%</span><Bar pct={h ? ph[p] / h * 100 : 0} color={PHASE_COLOR[p]} /></div>)}
      <p className={`${muted} mt-2`}>Team: {Object.entries(st).map(([i, x]) => `${person(ctx, i).name} ${hr(x)}`).join(', ') || 'none yet'}</p>
      <Hd n={5} t="Investment" /><Table min={0}><tbody><tr><td className={td}>Estimated labor cost</td><td className={`${td} text-right`}>{money(c)}</td></tr><tr><td className={td}>Direct expenses</td><td className={`${td} text-right`}>{money(expenses)}</td></tr><tr><td className={td}>Margin {m}%</td><td className={`${td} text-right`}>{money(qt - c - expenses)}</td></tr>
        <tr className="font-bold"><td className={td}>Proposed price</td><td className={`${td} text-right`}>{money(qt)}</td></tr>
        {pr.budget > 0 && <tr><td className={td}>Budget</td><td className={`${td} text-right`}>{money(pr.budget)} ({qt <= pr.budget ? 'within budget' : `over by ${money(qt - pr.budget)}`})</td></tr>}</tbody></Table>
      <Hd n={6} t="Assumptions and terms" /><p className="text-sm">{pr.terms || <span className={muted}>Add terms in Edit project.</span>}</p>
      <p className={`${muted} mt-2`}>Hours include planning, requirements, testing and QA where listed. Costs use each person’s hourly cost adjusted for utilization.</p></Card>
  </div>;
}
