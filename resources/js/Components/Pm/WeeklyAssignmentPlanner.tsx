import { useEffect, useMemo, useRef, useState } from 'react';
import PrefillBanner from './PrefillBanner';
import { cancelPrefill, completePrefill, revealPrefill, sameName, usePrefill, type Prefill } from '../../lib/pmPrefill';
import { pmApi } from '../../lib/pmApi';
import { TASK_PRIORITIES } from '../../types/pm';
import type { BriefContext, Project, WeeklyPlan, WeeklyPlanInput, WeeklyPlanTicket, WeeklyPlanTicketInput, WorkloadRow } from '../../types/pm';
import { EmptyState, btnPrimary, btnSecondary } from './ui/kit';
import { visitPm } from '../../lib/pmNav';
import BudgetManager from './Budget/BudgetManager';
import WeekBudget, { weekBudgetRows } from './Budget/WeekBudget';
import { useBudgets } from './Budget/useBudgets';
import PersonHours from './Budget/PersonHours';
import { hourlyFor, money } from '../../lib/pmBudget';

const inputCls = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500';

function dateValue(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function defaultWeek(): { start: string; end: string } {
  // Base the planning week on Nepal's calendar even when the PM is in Sydney.
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kathmandu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const start = new Date(Date.UTC(Number(get('year')), Number(get('month')) - 1, Number(get('day'))));
  const daysUntilSunday = (7 - start.getUTCDay()) % 7;
  start.setUTCDate(start.getUTCDate() + daysUntilSunday);
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 5);
  return { start: dateValue(start), end: dateValue(end) };
}

function blankTicket(dueDate: string): WeeklyPlanTicketInput {
  return {
    uid: `weekly-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: '',
    description: '',
    project_id: null,
    project_name: null,
    project_confirmed: false,
    assignee_employee_id: '',
    priority: 'Low',
    estimate_hours: null,
    due_date: dueDate,
    release_now: true,
  };
}

function editableTickets(tickets: WeeklyPlanTicket[]): WeeklyPlanTicketInput[] {
  return tickets.map((ticket) => ({
    uid: ticket.uid,
    title: ticket.title,
    description: ticket.description ?? '',
    project_id: ticket.project_id,
    project_name: ticket.project_name,
    project_confirmed: ticket.project_confirmed,
    assignee_employee_id: ticket.assignee_employee_id,
    priority: ticket.priority,
    estimate_hours: ticket.estimate_hours,
    due_date: ticket.due_date,
    release_now: ticket.release_now,
    carried_from: ticket.carried_from ?? null,
  }));
}

function statusLabel(status: string): string {
  return ({
    draft: 'Draft',
    submitted_for_approval: 'Awaiting approval',
    changes_requested: 'Changes requested',
    approved: 'Approved',
    releasing: 'Releasing',
    partially_released: 'Partially released',
    released: 'Released',
  } as Record<string, string>)[status] ?? status;
}

function errorText(error: any, fallback: string): string {
  const data = error?.response?.data;
  if (data?.error) return data.error;
  if (data?.errors) {
    const first = Object.values(data.errors)[0] as string[] | undefined;
    if (first?.[0]) return first[0];
  }
  return data?.message || fallback;
}

export default function WeeklyAssignmentPlanner() {
  const initialWeek = useMemo(() => defaultWeek(), []);
  const [plans, setPlans] = useState<WeeklyPlan[]>([]);
  const [selected, setSelected] = useState<WeeklyPlan | null>(null);
  const [ctx, setCtx] = useState<BriefContext | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [workloadRows, setWorkloadRows] = useState<WorkloadRow[]>([]);
  const [workloadReviewCount, setWorkloadReviewCount] = useState(0);
  const [title, setTitle] = useState('');
  const [weekStart, setWeekStart] = useState(initialWeek.start);
  const [weekEnd, setWeekEnd] = useState(initialWeek.end);
  const [notes, setNotes] = useState('');
  const [tickets, setTickets] = useState<WeeklyPlanTicketInput[]>([blankTicket(initialWeek.end)]);
  const [approvalNotes, setApprovalNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [acting, setActing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const employees = ctx?.employees ?? [];
  const editable = !selected || ['draft', 'changes_requested'].includes(selected.status);
  const teamCapacity = workloadRows.reduce((sum, employee) => sum + (employee.capacity ?? 0), 0);
  const proposedHoursByMember = new Map<string, number>();
  tickets.forEach((ticket) => {
    const name = employees.find((employee) => employee.employeeId === ticket.assignee_employee_id)?.name;
    if (name) proposedHoursByMember.set(name, (proposedHoursByMember.get(name) ?? 0) + (Number(ticket.estimate_hours) || 0));
  });
  const plannedHours = tickets.reduce((sum, ticket) => sum + (Number(ticket.estimate_hours) || 0), 0);
  const budgets = useBudgets();
  const week = { tickets, planId: selected?.id ?? null, editable, weekStart, weekEnd };
  const overBudget = budgets.data ? weekBudgetRows(budgets.data, week).filter((row) => row.over) : [];
  // Draft weeks are priced at today's rate; submitted weeks keep the rate saved with them.
  const ticketCost = (ticket: WeeklyPlanTicketInput, savedRate?: number | null) => {
    if (!budgets.data || !ticket.assignee_employee_id || !ticket.estimate_hours) return null;
    const hourly = (!editable ? savedRate : null) ?? hourlyFor(budgets.data.rates, ticket.assignee_employee_id);
    return hourly === null ? 'No cost rate for this person. Add it under Project budgets and cost rates.' : `Cost: ${money(Number(ticket.estimate_hours) * hourly)} (${money(hourly)}/h)`;
  };

  async function loadPlans(selectId?: number) {
    const { data } = await pmApi.weeklyPlans();
    setPlans(data.plans);
    void budgets.reload();
    const id = selectId ?? selected?.id;
    if (id) {
      const { data: detail } = await pmApi.weeklyPlan(id);
      applyPlan(detail.plan);
    }
  }

  function applyPlan(plan: WeeklyPlan) {
    setSelected(plan);
    setTitle(plan.title);
    setWeekStart(plan.week_start);
    setWeekEnd(plan.week_end);
    setNotes(plan.notes ?? '');
    setTickets(editableTickets(plan.tickets));
    setApprovalNotes(plan.approval_notes ?? '');
  }

  useEffect(() => {
    let alive = true;
    setLoading(true);
    Promise.all([pmApi.weeklyPlans(), pmApi.briefContext(), pmApi.projects()])
      .then(([planResponse, contextResponse, projectResponse]) => {
        if (!alive) return;
        setPlans(planResponse.data.plans);
        setCtx(contextResponse.data);
        setProjects(projectResponse.data.projects);
        const current = planResponse.data.plans.find((plan) => plan.week_start === initialWeek.start);
        if (current) {
          return pmApi.weeklyPlan(current.id).then(({ data }) => { if (alive) applyPlan(data.plan); }).catch((e) => { if (alive) setError(errorText(e, 'Could not load the weekly plan.')); });
        } else {
          setSelected(null);
          setTitle(`Weekly assignments · ${initialWeek.start}`);
          setWeekStart(initialWeek.start);
          setWeekEnd(initialWeek.end);
          setTickets([blankTicket(initialWeek.end)]);
        }
      })
      .catch((e) => { if (alive) setError(errorText(e, 'Could not load weekly planning data. Check Taskmandu access and try again.')); })
      .finally(() => { if (alive) setLoading(false); });
    pmApi.workload().then(({ data }) => {
      if (alive) {
        setWorkloadRows(data.workload ?? []);
        setWorkloadReviewCount(data.review_count ?? 0);
      }
    }).catch(() => {
      // Keep the planner usable when the workload endpoint is temporarily unavailable.
    });
    return () => { alive = false; };
    // The page is re-mounted when opened, so this initial load is intentional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function startNewPlan() {
    const week = defaultWeek();
    setSelected(null);
    setTitle(`Weekly assignments · ${week.start}`);
    setWeekStart(week.start);
    setWeekEnd(week.end);
    setNotes('');
    setTickets([blankTicket(week.end)]);
    setApprovalNotes('');
    setError(null);
    setNotice(null);
  }

  function updateTicket(index: number, patch: Partial<WeeklyPlanTicketInput>) {
    setTickets((current) => current.map((ticket, i) => i === index ? { ...ticket, ...patch } : ticket));
  }

  function changeProject(index: number, projectId: string) {
    const project = projects.find((item) => item._id === projectId);
    updateTicket(index, {
      project_id: projectId || null,
      project_name: project?.name ?? null,
      project_confirmed: Boolean(project),
    });
  }

  function changeWeekStart(value: string) {
    setWeekStart(value);
    if (!value) return;
    const start = new Date(`${value}T00:00:00Z`);
    if (Number.isNaN(start.getTime())) return;
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 5);
    const endValue = dateValue(end);
    setWeekEnd(endValue);
    setTickets((current) => current.map((ticket) => ({
      ...ticket,
      due_date: ticket.due_date < value || ticket.due_date > endValue ? endValue : ticket.due_date,
    })));
  }

  function addTicket() {
    setTickets((current) => [...current, blankTicket(weekEnd)]);
  }

  const previousPlan = !selected ? [...plans].filter((plan) => plan.week_start < weekStart).sort((a, b) => b.week_start.localeCompare(a.week_start))[0] ?? null : null;

  async function carryOver() {
    if (!previousPlan) return;
    setError(null);
    try {
      const { data } = await pmApi.weeklyPlanUnfinished(previousPlan.id);
      const existing = new Set(tickets.map((t) => t.title.trim().toLowerCase()).filter(Boolean));
      const fresh = data.tickets.filter((t) => !existing.has(t.title.trim().toLowerCase())).map((t) => ({ ...blankTicket(weekEnd), ...t, release_now: true }));
      if (!fresh.length) { setNotice('Nothing to carry over. Last week\'s assignments are all finished or already here.'); return; }
      setTickets((current) => [...current.filter((t) => t.title.trim() || t.description.trim()), ...fresh]);
      setNotice(`Carried over ${fresh.length} unfinished assignment${fresh.length === 1 ? '' : 's'} from ${previousPlan.week_start}. Check the due dates, then save the draft.`);
    } catch (e) { setError(errorText(e, 'Could not load last week\'s assignments.')); }
  }

  function removeTicket(index: number) {
    setTickets((current) => current.filter((_, i) => i !== index));
  }

  function payload(): WeeklyPlanInput {
    return {
      title: title.trim() || `Weekly assignments · ${weekStart}`,
      week_start: weekStart,
      week_end: weekEnd,
      notes,
      tickets: tickets.map((ticket) => ({
        ...ticket,
        title: ticket.title.trim(),
        description: ticket.description.trim(),
        project_name: ticket.project_name || null,
        project_id: ticket.project_id || null,
        project_confirmed: Boolean(ticket.project_id && ticket.project_confirmed),
        estimate_hours: ticket.estimate_hours === null ? null : Number(ticket.estimate_hours),
      })),
    };
  }

  function validateDraft(): string | null {
    if (!weekStart || !weekEnd || weekEnd < weekStart) return 'Choose a valid Sunday–Friday planning range.';
    const startDate = new Date(`${weekStart}T00:00:00Z`);
    const endDate = new Date(`${weekEnd}T00:00:00Z`);
    const spanDays = (endDate.getTime() - startDate.getTime()) / 86_400_000;
    if (startDate.getUTCDay() !== 0 || endDate.getUTCDay() !== 5 || spanDays !== 5) {
      return 'The weekly plan must start Sunday and end Friday (Nepal time).';
    }
    if (tickets.some((ticket) => ticket.due_date < weekStart || ticket.due_date > weekEnd)) {
      return 'Every assignment due date must fall within this Sunday–Friday week.';
    }
    if (tickets.length === 0) return 'Add at least one assignment.';
    if (tickets.some((ticket) => !ticket.title.trim())) return 'Every assignment needs a clear task title.';
    if (tickets.some((ticket) => !ticket.assignee_employee_id)) return 'Choose an assignee for every assignment.';
    if (tickets.some((ticket) => !ticket.due_date)) return 'Choose a due date for every assignment.';
    if (tickets.some((ticket) => ticket.project_id && !ticket.project_confirmed)) return 'Confirm each selected Taskmandu project.';
    return null;
  }

  // "Send to…" from My Action List: add the note as an assignment in an editable week. Saved only when you press Save.
  const incoming = usePrefill(['weekly']);
  const [fromNote, setFromNote] = useState<{ note: Prefill; uid: string; hint: string } | null>(null);
  const applied = useRef('');

  async function addFromNote(note: Prefill) {
    let base = tickets;
    let start = weekStart;
    let end = weekEnd;
    if (!editable) {
      // The open week is locked: use the first week that is still a draft or has no plan yet.
      const cursor = new Date(`${defaultWeek().start}T00:00:00Z`);
      let existing: WeeklyPlan | undefined;
      for (;;) {
        start = dateValue(cursor);
        existing = plans.find((plan) => plan.week_start === start);
        if (!existing || ['draft', 'changes_requested'].includes(existing.status)) break;
        cursor.setUTCDate(cursor.getUTCDate() + 7);
      }
      if (existing) {
        const { data } = await pmApi.weeklyPlan(existing.id);
        applyPlan(data.plan);
        base = editableTickets(data.plan.tickets); end = data.plan.week_end;
      } else {
        cursor.setUTCDate(cursor.getUTCDate() + 5);
        end = dateValue(cursor);
        setSelected(null); setTitle(`Weekly assignments · ${start}`); setWeekStart(start); setWeekEnd(end); setNotes(''); setApprovalNotes('');
        base = [];
      }
    }
    const inWeek = note.due >= start && note.due <= end;
    const project = projects.find((p) => sameName(p.name, note.project)) ?? projects.find((p) => sameName(p.name, note.business));
    const ticket: WeeklyPlanTicketInput = {
      ...blankTicket(inWeek ? note.due : end), title: note.title, description: note.details === note.title ? '' : note.details,
      priority: note.priority, project_id: project?._id ?? null, project_name: project?.name ?? null, project_confirmed: Boolean(project),
    };
    setTickets([...base.filter((t) => t.title.trim() || t.description.trim()), ticket]);
    setError(null); setNotice(null);
    setFromNote({ note, uid: ticket.uid, hint: `Choose an assignee.${note.due && !inWeek ? ` Your due date ${note.due} is outside this week, so it is set to ${end}.` : ''}` });
    revealPrefill(`weekly-ticket-${ticket.uid}`);
  }

  useEffect(() => {
    if (!incoming || loading || applied.current === incoming.key) return;
    applied.current = incoming.key;
    addFromNote(incoming).catch((e) => setError(errorText(e, 'Could not open a weekly plan for this note.')));
  }, [incoming?.key, loading]);
  // Assignment removed, or another plan opened, before saving: drop the hand-over.
  useEffect(() => {
    if (fromNote && !tickets.some((t) => t.uid === fromNote.uid)) { cancelPrefill(fromNote.note); setFromNote(null); }
  }, [tickets, fromNote]);

  async function persist(): Promise<WeeklyPlan | null> {
    const validation = validateDraft();
    if (validation) { setError(validation); return null; }
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const data = payload();
      const response = selected
        ? await pmApi.updateWeeklyPlan(selected.id, data)
        : await pmApi.createWeeklyPlan(data);
      if (fromNote && data.tickets.some((t) => t.uid === fromNote.uid)) {
        void completePrefill(fromNote.note, data.tickets.find((t) => t.uid === fromNote.uid)!.title); setFromNote(null);
      }
      applyPlan(response.data.plan);
      await loadPlans(response.data.plan.id);
      setNotice('Weekly assignment draft saved.');
      return response.data.plan;
    } catch (e) {
      setError(errorText(e, 'Could not save the weekly plan.'));
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function submitForApproval() {
    const plan = await persist();
    if (!plan) return;
    setActing(true);
    setError(null);
    try {
      const { data } = await pmApi.submitWeeklyPlan(plan.id);
      applyPlan(data.plan);
      await loadPlans(plan.id);
      setNotice('Weekly batch submitted for approval. No Taskmandu tickets have been created yet.');
    } catch (e) {
      setError(errorText(e, 'Could not submit the weekly plan.'));
    } finally {
      setActing(false);
    }
  }

  async function approveAndRelease() {
    if (!selected) return;
    setActing(true);
    setError(null);
    setNotice(null);
    try {
      const { data } = await pmApi.approveReleaseWeeklyPlan(selected.id, approvalNotes.trim() || undefined);
      applyPlan(data.plan);
      await loadPlans(selected.id);
      setNotice(`Approval recorded. ${data.release.released} Taskmandu ticket(s) released, ${data.release.queued} kept in the next-task queue, ${data.release.failed} failed.`);
    } catch (e) {
      setError(errorText(e, 'Approval or automatic Taskmandu release failed.'));
    } finally {
      setActing(false);
    }
  }

  async function releaseQueued() {
    if (!selected) return;
    setActing(true); setError(null); setNotice(null);
    try {
      const { data } = await pmApi.releaseQueuedWeeklyPlan(selected.id);
      applyPlan(data.plan); await loadPlans(selected.id);
      setNotice(`${data.release.released} queued Taskmandu ticket(s) released; ${data.release.failed} failed.`);
    } catch (e) { setError(errorText(e, 'Could not release queued assignments.')); }
    finally { setActing(false); }
  }

  async function retryFailed() {
    if (!selected) return;
    setActing(true); setError(null); setNotice(null);
    try {
      const { data } = await pmApi.retryFailedWeeklyPlan(selected.id);
      applyPlan(data.plan); await loadPlans(selected.id);
      setNotice(`${data.release.released} failed assignment(s) successfully released; ${data.release.failed} still failed.`);
    } catch (e) { setError(errorText(e, 'Could not retry failed assignments.')); }
    finally { setActing(false); }
  }

  async function recoverInterrupted() {
    if (!selected) return;
    setActing(true); setError(null); setNotice(null);
    try {
      const { data } = await pmApi.recoverWeeklyPlanRelease(selected.id);
      applyPlan(data.plan);
      await loadPlans(selected.id);
      setNotice('Interrupted release recovered. Sync Taskmandu, then retry only the failed assignments.');
    } catch (e) { setError(errorText(e, 'Could not recover the interrupted release.')); }
    finally { setActing(false); }
  }

  async function requestChanges() {
    if (!selected || !approvalNotes.trim()) { setError('Enter the boss feedback or changes required first.'); return; }
    setActing(true); setError(null); setNotice(null);
    try {
      const { data } = await pmApi.requestWeeklyPlanChanges(selected.id, approvalNotes.trim());
      applyPlan(data.plan); await loadPlans(selected.id);
      setNotice('The plan was returned for changes. Edit the assignments and submit it again.');
    } catch (e) { setError(errorText(e, 'Could not return the plan for changes.')); }
    finally { setActing(false); }
  }

  async function deleteDraft() {
    if (!selected) return;
    if (!window.confirm('Delete this unreleased weekly draft?')) return;
    setActing(true); setError(null);
    try {
      await pmApi.deleteWeeklyPlan(selected.id);
      setPlans((current) => current.filter((plan) => plan.id !== selected.id));
      void budgets.reload();
      startNewPlan();
      setNotice('Weekly draft deleted.');
    } catch (e) { setError(errorText(e, 'Could not delete the weekly draft.')); }
    finally { setActing(false); }
  }

  const hasQueue = selected?.tickets.some((ticket) => ticket.push_state === 'queued') ?? false;
  const hasFailed = selected?.tickets.some((ticket) => ticket.push_state === 'failed') ?? false;

  const STEPS = ['draft', 'submitted_for_approval', 'approved', 'released'];
  const stepIndex = !selected ? 0 : selected.status === 'changes_requested' ? 0 : selected.status === 'releasing' || selected.status === 'partially_released' ? 2 : Math.max(0, STEPS.indexOf(selected.status));
  const STEP_LABELS = ['1 Draft', '2 Approval', '3 Release', '4 Done'];
  const WEEK_CAP = 36;
  const lbl = 'block text-[11px] font-medium text-slate-500';

  return <div className="flex flex-col gap-4">
    {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
    {notice && <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">{notice}</div>}
    {!loading && !ctx && <EmptyState title="Taskmandu team data unavailable">The weekly planner needs the same employee list used by Brief to tickets. Check Taskmandu connectivity, then reload this page.</EmptyState>}

    <section className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">Week
          <select className="rounded-lg border border-slate-200 bg-white py-1.5 pl-2.5 pr-7 text-sm" value={selected?.id ?? ''} onChange={(e) => { const id = Number(e.target.value); if (!id) { startNewPlan(); return; } pmApi.weeklyPlan(id).then(({ data }) => applyPlan(data.plan)).catch((err) => setError(errorText(err, 'Could not open this plan.'))); }}>
            <option value="">{selected ? 'New week…' : `New: ${weekStart} to ${weekEnd}`}</option>
            {plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.week_start} to {plan.week_end} · {statusLabel(plan.status)} · {plan.counts.total} tasks</option>)}
          </select>
        </label>
        <button type="button" className={btnSecondary} onClick={startNewPlan}>+ New week</button>
        {loading && <span className="text-xs text-slate-500">Loading…</span>}
        <ol className="ml-auto flex items-center gap-1.5 text-xs" aria-label="Plan progress">
          {STEP_LABELS.map((label, n) => <li key={label} className={`rounded-full px-2.5 py-1 ${n < stepIndex ? 'bg-green-100 text-green-800' : n === stepIndex ? 'bg-indigo-600 font-semibold text-white' : 'bg-slate-100 text-slate-400'}`}>{label}</li>)}
        </ol>
      </div>
      <p className="mt-2 text-xs text-slate-500">One plan per week, Sunday to Friday (Nepal time). Nothing is created in Taskmandu until the plan is approved. {selected && <b className="text-slate-700">Status: {statusLabel(selected.status)}.</b>}</p>
    </section>

    <BudgetManager budgets={budgets} projects={projects} />

    {overBudget.length > 0 && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      <b>Over budget:</b> {overBudget.map((r) => r.name).join(', ')}. You can still save and submit, or revise the budget first.
    </div>}

    {selected && !['draft'].includes(selected.status) && <section id="weekly-plan-approval" className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">{selected.status === 'submitted_for_approval' ? 'Waiting for your approval' : selected.status === 'changes_requested' ? 'Changes requested' : 'Release status'}</h2>
        <p className="text-xs text-slate-600">Created: {selected.counts.released} · Queued: {selected.counts.queued} · Failed: {selected.counts.failed}</p>
      </div>
      {selected.status === 'submitted_for_approval' && <>
        <label className="mt-3 block text-xs font-medium text-slate-600">Approval notes (optional)
          <textarea className={inputCls} rows={2} value={approvalNotes} onChange={(e) => setApprovalNotes(e.target.value)} placeholder="Boss approval notes or conditions…" />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className={btnPrimary} disabled={acting} onClick={() => void approveAndRelease()}>{acting ? 'Approving and releasing…' : 'Approve and release to Taskmandu'}</button>
          <button type="button" className={btnSecondary} disabled={acting} onClick={() => void requestChanges()}>Return for changes</button>
        </div>
      </>}
      {selected.status === 'releasing' && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        <p>Release is still running. Do not start another one yet.</p>
        {selected.release_started_at && Date.now() - new Date(selected.release_started_at).getTime() >= 5 * 60 * 1000
          ? <button type="button" className={btnSecondary + ' mt-2'} disabled={acting} onClick={() => void recoverInterrupted()}>{acting ? 'Recovering…' : 'Recover interrupted release'}</button>
          : <p className="mt-1 text-xs">Recovery becomes available after five minutes if the server process was interrupted.</p>}
      </div>}
      {['approved', 'partially_released'].includes(selected.status) && (hasQueue || hasFailed) && <div className="mt-3 flex flex-wrap gap-2">
        {hasQueue && <button type="button" className={btnPrimary} disabled={acting} onClick={() => void releaseQueued()}>{acting ? 'Releasing…' : 'Release queued assignments'}</button>}
        {hasFailed && <button type="button" className={btnSecondary} disabled={acting} onClick={() => void retryFailed()}>{acting ? 'Retrying…' : 'Retry failed tickets only'}</button>}
      </div>}
      {selected.status === 'released' && <p className="mt-2 text-sm font-medium text-green-700">All assignments have been released to Taskmandu.</p>}
      {selected.status === 'changes_requested' && <p className="mt-2 text-sm text-amber-800">{selected.approval_notes || 'Edit the assignments below and submit again.'}</p>}
      {selected.approved_by && <p className="mt-2 text-xs text-slate-500">Approved by {selected.approved_by}{selected.approved_at ? ` · ${new Date(selected.approved_at).toLocaleString()}` : ''}. {selected.approval_notes || ''}</p>}
    </section>}

    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <section id="weekly-plan-editor" className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Assignments ({tickets.length})</h2>
            <p className="text-xs text-slate-500">Each row becomes one Taskmandu ticket after approval.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {editable && previousPlan && <button type="button" className={btnSecondary} onClick={() => void carryOver()} title={`From the plan starting ${previousPlan.week_start}`}>Carry over unfinished from last week</button>}
            {editable && <button type="button" className={btnSecondary} onClick={addTicket}>+ Add assignment</button>}
          </div>
        </div>

        <details className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-sm">
          <summary className="cursor-pointer text-xs font-medium text-slate-600">Plan title and dates: {weekStart} to {weekEnd}</summary>
          <div className="mt-2 grid gap-3 md:grid-cols-3">
            <label className={lbl}>Plan title<input className={inputCls} value={title} disabled={!editable} onChange={(e) => setTitle(e.target.value)} placeholder="Weekly assignments" /></label>
            <label className={lbl}>Starts (Sunday)<input type="date" className={inputCls} value={weekStart} disabled={!editable} onChange={(e) => changeWeekStart(e.target.value)} /></label>
            <label className={lbl}>Ends (Friday)<input type="date" className={inputCls} value={weekEnd} disabled={!editable} onChange={(e) => setWeekEnd(e.target.value)} /></label>
          </div>
        </details>

        {fromNote && <div className="mt-3"><PrefillBanner action="Save draft" extra={fromNote.hint} /></div>}

        <div className="mt-3 space-y-3">
          {tickets.map((ticket, index) => {
            const saved = selected?.tickets[index];
            const state = saved?.push_state;
            return <article key={ticket.uid} id={`weekly-ticket-${ticket.uid}`} className={`rounded-lg border p-3 ${fromNote?.uid === ticket.uid ? 'border-sky-400 ring-2 ring-sky-100' : 'border-slate-200'}`}>
              <div className="flex flex-wrap items-start gap-x-2 gap-y-2 sm:flex-nowrap">
                <span className="order-1 mt-0 w-5 shrink-0 text-xs font-semibold text-slate-400 sm:mt-2">{index + 1}</span>
                <div className="order-3 min-w-0 basis-full space-y-2 sm:order-2 sm:basis-auto sm:flex-1">
                  <input aria-label="Task title" className={inputCls + ' font-medium'} value={ticket.title} disabled={!editable} onChange={(e) => updateTicket(index, { title: e.target.value })} placeholder="Task title, e.g. [QA] AdEvents: full pre-event website QA" />
                  <textarea aria-label="Objective, scope and acceptance criteria" className={inputCls} rows={2} value={ticket.description} disabled={!editable} onChange={(e) => updateTicket(index, { description: e.target.value })} placeholder="What to do, the expected deliverable, and how completion will be checked" />
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
                    <label className={lbl + ' col-span-2 sm:col-span-1 xl:col-span-2'}>Assignee
                      <select className={inputCls} value={ticket.assignee_employee_id} disabled={!editable} onChange={(e) => updateTicket(index, { assignee_employee_id: e.target.value })}>
                        <option value="">Choose…</option>
                        {employees.map((employee) => <option key={employee.employeeId} value={employee.employeeId}>{employee.name}</option>)}
                      </select>
                    </label>
                    <label className={lbl + ' col-span-2 sm:col-span-1 xl:col-span-2'}>Project
                      <select className={inputCls} value={ticket.project_id ?? ''} disabled={!editable} onChange={(e) => changeProject(index, e.target.value)}>
                        <option value="">Standalone task</option>
                        {projects.map((project) => <option key={project._id} value={project._id}>{project.name}</option>)}
                      </select>
                    </label>
                    <label className={lbl}>Priority
                      <select className={inputCls} value={ticket.priority} disabled={!editable} onChange={(e) => updateTicket(index, { priority: e.target.value as WeeklyPlanTicketInput['priority'] })}>
                        {TASK_PRIORITIES.map((priority) => <option key={priority} value={priority}>{priority}</option>)}
                      </select>
                    </label>
                    <label className={lbl}>Hours
                      <input type="number" min="0" max="1000" step="0.5" className={inputCls} value={ticket.estimate_hours ?? ''} disabled={!editable} onChange={(e) => updateTicket(index, { estimate_hours: e.target.value === '' ? null : Number(e.target.value) })} placeholder="6" />
                    </label>
                    <label className={lbl + ' col-span-2 sm:col-span-1 xl:col-span-2'}>Due
                      <input type="date" className={inputCls} value={ticket.due_date} min={weekStart} max={weekEnd} disabled={!editable} onChange={(e) => updateTicket(index, { due_date: e.target.value })} />
                    </label>
                    <label className="col-span-2 flex items-center gap-2 self-end rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 sm:col-span-3 xl:col-span-4">
                      <input type="checkbox" checked={ticket.release_now} disabled={!editable} onChange={(e) => updateTicket(index, { release_now: e.target.checked })} />
                      Release with this batch (untick to keep in the next-task queue)
                    </label>
                  </div>
                  {ticketCost(ticket, saved?.hourly_rate) && <p className="text-xs text-slate-500">{ticketCost(ticket, saved?.hourly_rate)}</p>}
                  {saved?.push_error && <p className="text-xs text-red-700">{saved.push_error}</p>}
                  {saved?.task_id && <p className="text-xs text-green-700">Taskmandu ID: {saved.task_id}{saved.task_url ? <> · <a className="underline" href={saved.task_url} target="_blank" rel="noreferrer">Open task</a></> : ''}</p>}
                </div>
                <div className="order-2 ml-auto flex shrink-0 items-center gap-2 sm:order-3 sm:ml-0 sm:flex-col sm:items-end sm:gap-1.5">
                  {state && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${state === 'released' ? 'bg-green-100 text-green-800' : state === 'failed' ? 'bg-red-100 text-red-800' : state === 'queued' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>{state === 'released' ? 'Created' : state}</span>}
                  {editable && <button type="button" className="text-xs text-red-600 hover:underline" onClick={() => removeTicket(index)}>Remove</button>}
                </div>
              </div>
            </article>;
          })}
        </div>

        <label className="mt-3 block text-xs font-medium text-slate-600">Planning notes and dependencies
          <textarea className={inputCls} rows={2} value={notes} disabled={!editable} onChange={(e) => setNotes(e.target.value)} placeholder="Key priorities, dependencies, boss decisions or risks for this week" />
        </label>
        {editable && <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <button type="button" className={btnPrimary} disabled={saving || acting || loading} onClick={() => void persist()}>{saving ? 'Saving…' : 'Save draft'}</button>
          <button type="button" className={btnSecondary} disabled={saving || acting || loading} onClick={() => void submitForApproval()}>{acting ? 'Submitting…' : 'Save and submit for approval'}</button>
          {selected && <button type="button" className="ml-auto rounded-lg border border-red-200 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50" disabled={acting || saving} onClick={() => void deleteDraft()}>Delete draft</button>}
        </div>}
      </section>

      <aside className="space-y-4 lg:self-start">
        <PersonHours tickets={tickets} nameOf={(id) => employees.find((e) => e.employeeId === id)?.name ?? 'Unknown'} weeklyHours={budgets.data?.settings.weekly_hours ?? 40} />

        {budgets.data && <WeekBudget data={budgets.data} week={week} />}

        <section id="weekly-plan-summary" className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <h2 className="mb-2 text-sm font-semibold text-slate-900">This batch</h2>
          <dl className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-slate-50 p-2"><dd className="text-lg font-semibold">{tickets.length}</dd><dt className="text-[11px] text-slate-500">Tasks</dt></div>
            <div className="rounded-lg bg-slate-50 p-2"><dd className="text-lg font-semibold">{plannedHours}h</dd><dt className="text-[11px] text-slate-500">Estimated</dt></div>
            <div className="rounded-lg bg-slate-50 p-2"><dd className="text-lg font-semibold">{tickets.filter((t) => !t.release_now).length}</dd><dt className="text-[11px] text-slate-500">Queued</dt></div>
          </dl>
        </section>

        <section id="weekly-plan-capacity" className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <h2 className="text-sm font-semibold text-slate-900">Who has room</h2>
          <p className="mb-3 text-xs text-slate-500">Hours already due this week plus this plan, against {WEEK_CAP}h scheduled per person.</p>
          {workloadRows.length ? <ul className="space-y-2.5">
            {[...workloadRows].sort((a, b) => ((a.week_hours ?? 0) + (proposedHoursByMember.get(a.name) ?? 0)) - ((b.week_hours ?? 0) + (proposedHoursByMember.get(b.name) ?? 0))).map((m) => {
              const now = m.week_hours ?? 0; const add = proposedHoursByMember.get(m.name) ?? 0; const total = now + add;
              return <li key={m.name}>
                <div className="flex items-baseline justify-between gap-2 text-sm"><span className="truncate font-medium text-slate-800">{m.name}</span><span className={`shrink-0 text-xs tabular-nums ${total > WEEK_CAP ? 'font-semibold text-red-600' : 'text-slate-600'}`}>{total}h / {WEEK_CAP}h</span></div>
                <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-slate-100"><span className="bg-slate-400" style={{ width: `${Math.min(100, (now / WEEK_CAP) * 100)}%` }} /><span className={total > WEEK_CAP ? 'bg-red-500' : 'bg-indigo-500'} style={{ width: `${Math.max(0, Math.min(100 - Math.min(100, (now / WEEK_CAP) * 100), (add / WEEK_CAP) * 100))}%` }} /></div>
                <p className="mt-0.5 text-[11px] text-slate-500">{now}h existing{add ? ` + ${add}h in this plan` : ''}{m.overdue ? ` · ${m.overdue} overdue` : ''}</p>
              </li>;
            })}
          </ul> : <p className="text-sm text-slate-500">{loading ? 'Loading workload…' : 'Workload unavailable. Press Sync now on the Command center.'}</p>}
          {workloadReviewCount > 0 && <p className="mt-3 text-xs text-slate-500">{workloadReviewCount} task{workloadReviewCount === 1 ? '' : 's'} still need a category; this does not change hours.</p>}
          <button type="button" className="mt-3 text-xs font-medium text-indigo-700 hover:underline" onClick={() => visitPm('team')}>Open Team workload →</button>
        </section>

        <details className="rounded-xl border border-slate-200/80 bg-white p-4 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <summary className="cursor-pointer text-sm font-semibold text-slate-900">Team schedule (Nepal time)</summary>
          <p className="mt-2 text-xs text-slate-600">Sunday to Friday, 12:00 pm to 6:00 pm NPT. Saturday off. 36 scheduled hours per week before breaks.</p>
          <p className="mt-1 text-xs text-slate-600">Your Sydney availability is 7:00 am to 10:00 pm. Sydney is 4h15 or 5h15 ahead of Nepal depending on daylight saving. Use Taskmandu handovers after your hours end.</p>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
            <button type="button" className="text-indigo-700 hover:underline" onClick={() => visitPm('projects', { ptab: 'tasks' })}>All tasks</button>
            <button type="button" className="text-indigo-700 hover:underline" onClick={() => visitPm('qa')}>QA Center</button>
            <button type="button" className="text-indigo-700 hover:underline" onClick={() => visitPm('operations')}>Operations</button>
          </div>
        </details>
      </aside>
    </div>
  </div>;
}
