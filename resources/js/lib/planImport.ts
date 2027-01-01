/**
 * Paste-to-fill for Goals & plans and System planning.
 * One template creates goals, plans, milestones, tasks and system designs at once; the same field
 * labels fill any single form. Nothing here talks to the server: it only turns text into data.
 */
import type { Employee, Project, PmBusiness, PmMilestoneSubtask, PmMilestoneTask, PmOperationGoalType, PmOperationPriority, TaskPriority, PmOperationGoal, PmOperationPlan } from '../types/pm';

export const GOAL_TYPES: PmOperationGoalType[] = ['business_goal', 'event', 'launch', 'marketing', 'deadline', 'decision', 'opportunity', 'other'];
export const PRIORITIES: PmOperationPriority[] = ['auto', 'urgent', 'high', 'medium', 'low'];
export const GOAL_STATUSES = ['active', 'completed', 'cancelled'] as const;
export const MILESTONE_STATUSES = ['planned', 'in_progress', 'completed', 'blocked', 'cancelled'] as const;
export const SYSTEM_TYPES = ['admin_dashboard', 'website'] as const;

/* ---------------- templates ---------------- */

export const IMPORT_TEMPLATE = `BUSINESS: <business name exactly as in the PM app, or leave blank>

# GOAL: <goal title>
Type: business_goal
Priority: high
Start: YYYY-MM-DD
Target: YYYY-MM-DD
Status: active
Description:
<the outcome the business wants, in plain words>
Notes:
<research notes / how success is measured>

## PLAN: <plan title, e.g. NOW – Foundations>
Priority: high
Start: YYYY-MM-DD
Target: YYYY-MM-DD
Objective:
<what this plan achieves>
Background:
<context / research>
Approach:
<how we will do it>
Outcomes:
<expected results>
Risks:
<risks and dependencies>
Resources:
<people, tools, budget>

### TASK: <task title>
Target: YYYY-MM-DD
Status: planned
Success:
<how we know it is done>
Owner: <staff name as in Taskmandu>
Project: <Taskmandu project name, or blank>
Priority: medium
Due: YYYY-MM-DD
Estimate: <hours>
Description:
<what needs to be done, rules, what to hand over>
Dependencies:
<what must happen first>
Notes:
<how to test it, anything else>
Subtasks:
- <step> | <owner, or blank> | YYYY-MM-DD
`;

export const GOAL_TEMPLATE = `Title: <goal title>
Business: <business name, or blank>
Type: business_goal
Priority: high
Start: YYYY-MM-DD
Target: YYYY-MM-DD
Status: active
Description:
<the outcome the business wants>
Notes:
<research notes / success measures>
`;

export const PLAN_TEMPLATE = `Title: <plan title>
Business: <business name, or blank>
Goal: <goal title this plan belongs to, or blank>
Priority: high
Start: YYYY-MM-DD
Target: YYYY-MM-DD
Objective:
<what this plan achieves>
Background:
<context / research>
Approach:
<how we will do it>
Outcomes:
<expected results>
Risks:
<risks and dependencies>
Resources:
<people, tools, budget>
`;

export const MILESTONE_TEMPLATE = `Title: <task title>
Goal: <goal title it counts towards, or blank>
Target: YYYY-MM-DD
Status: planned
Success:
<how we know it is done>
Owner: <staff name as in Taskmandu>
Project: <Taskmandu project name, or blank>
Priority: medium
Due: YYYY-MM-DD
Estimate: <hours>
Description:
<what needs to be done, rules, what to hand over>
Dependencies:
<what must happen first>
Notes:
<how to test it, anything else>
Subtasks:
- <step> | <owner, or blank> | YYYY-MM-DD
`;

export const SYSTEM_TEMPLATE = `Name: <system name>
Business: <business name, or blank>
Type: admin_dashboard
Purpose:
<what the system is for and who uses it>

## SCREEN: <sidebar item / screen / page title>
Description:
<what users see here>
Requirements:
<functions, fields, actions, permissions>

References:
- https://example.com | title | notes
Ideas:
- <idea>
Discussion:
<decisions and open points>
`;

export function buildAiPrompt(businessNames: string[], today: string): string {
  return `You are helping me plan work in my project-management app. It has Goals, Plans (phases under a goal), Tasks (admin dashboards or websites).

STEP 1 - DISCUSS. Talk it through with me first. Ask one or two questions at a time until you understand: which business this is for, the goals, the plans (phases) under each goal, the tasks in each plan, and any system (admin dashboard or website) that needs designing. Do NOT write the template yet. When I say "create the forms", go to step 2.

STEP 2 - OUTPUT. Reply with ONE code block containing the template below, completely filled in. Rules:
- Keep the exact headings and field names. Repeat the GOAL / PLAN / TASK blocks as many times as needed. Delete any block or field that does not apply. Do not add other fields.
- A PLAN belongs to the GOAL above it. A TASK belongs to the PLAN above it. A SCREEN belongs to the SYSTEM above it.
- BUSINESS must be exactly one of: ${businessNames.length ? businessNames.join(' | ') : '(none set up yet)'}, or blank.
- Dates are YYYY-MM-DD. Today is ${today}. Leave a date out if it is unknown. Never invent one.
- Goal Type: ${GOAL_TYPES.join(' | ')}
- Priority: ${PRIORITIES.join(' | ')}
- Goal Status: ${GOAL_STATUSES.join(' | ')}
- Task Status: ${MILESTONE_STATUSES.join(' | ')}
- System Type: ${SYSTEM_TYPES.join(' | ')}
- Never repeat a task that already exists. To add work to an existing goal or plan, write its heading with exactly the same title and put only new tasks under it. Make a new goal or plan only when none is relevant.
- Do not invent facts. If something is unknown, leave that field out and list it as an open question after the code block.
- Write so a non-technical boss can understand it.

TEMPLATE:
${IMPORT_TEMPLATE}`;
}

/* ---------------- low-level helpers ---------------- */

const PLACEHOLDER_LINE = /^\s*<[^>\n]*>\s*$/;
const clean = (s: string | undefined) => (s ?? '').split('\n').filter(l => !PLACEHOLDER_LINE.test(l)).join('\n').trim();
const isPlaceholderTitle = (t: string) => !t.trim() || /^<.*>$/.test(t.trim());
const cap = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);
const norm = (s: string) => s.trim().toLowerCase().replace(/[\s-]+/g, '_');

function readFields(lines: string[], keys: string[]): Record<string, string> {
  const re = new RegExp(`^\\s*(${keys.join('|')})\\s*:\\s*(.*)$`, 'i');
  const out: Record<string, string> = {};
  let cur: string | null = null;
  for (const raw of lines) {
    const m = raw.match(re);
    if (m) { cur = m[1].toLowerCase(); out[cur] = m[2]; continue; }
    if (cur) out[cur] += '\n' + raw;
  }
  for (const k of Object.keys(out)) out[k] = clean(out[k]);
  return out;
}

function enumValue<T extends string>(raw: string | undefined, allowed: readonly T[], fallback: T, label: string, warn: string[]): T {
  const v = clean(raw);
  if (!v) return fallback;
  const n = norm(v) as T;
  if ((allowed as readonly string[]).includes(n)) return n;
  warn.push(`${label}: "${v}" is not allowed, using "${fallback}".`);
  return fallback;
}

function dateValue(raw: string | undefined, label: string, warn: string[]): string | null {
  const v = clean(raw);
  if (!v || /^y{4}-m{2}-d{2}$/i.test(v)) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { const d = new Date(v + 'T00:00:00Z'); if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v) return v; }
  warn.push(`${label}: "${v}" is not a YYYY-MM-DD date, left empty.`);
  return null;
}

/** Drops a start date that falls after the target date, because the server rejects that. */
function orderedDates(start: string | null, target: string | null, label: string, warn: string[]): [string | null, string | null] {
  if (start && target && start > target) { warn.push(`${label}: start is after target, start left empty.`); return [null, target]; }
  return [start, target];
}

const bulletLines = (s: string): string[] => s.split('\n').map(l => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(l => l && !PLACEHOLDER_LINE.test(l));

function checklistOf(s: string): { text: string; done: boolean }[] {
  return s.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const done = /^[-*•]?\s*\[[xX]\]/.test(l);
    return { text: cap(l.replace(/^[-*•]?\s*(?:\[[ xX]\]\s*)?/, '').trim(), 500), done };
  }).filter(i => i.text && !PLACEHOLDER_LINE.test(i.text));
}

function referencesOf(s: string, warn: string[]): { url: string; title?: string; notes?: string }[] {
  return bulletLines(s).flatMap(line => {
    const [url, title, ...rest] = line.split('|').map(p => p.trim());
    if (!/^https?:\/\/\S+$/i.test(url || '')) { warn.push(`Reference "${line}" has no valid http(s) link, skipped.`); return []; }
    return [{ url: cap(url, 2000), ...(title ? { title: cap(title, 200) } : {}), ...(rest.join(' | ') ? { notes: cap(rest.join(' | '), 3000) } : {}) }];
  });
}

export function findBusiness(name: string, businesses: PmBusiness[]): PmBusiness | null {
  const n = name.trim().toLowerCase();
  if (!n || /^<.*>$/.test(n)) return null;
  return businesses.find(b => b.name.toLowerCase() === n) || businesses.find(b => b.slug.toLowerCase() === n.replace(/\s+/g, '-'))
    || businesses.find(b => b.name.toLowerCase().includes(n) || n.includes(b.name.toLowerCase())) || null;
}

/* ---------------- milestone task details ---------------- */

const TASK_KEYS = ['owner', 'responsible', 'project', 'priority', 'due', 'estimate', 'description', 'dependencies', 'notes', 'subtasks', 'checklist'];

/** Exact name first, otherwise the only name that contains what was typed (so a first name works). */
export function matchByName<T extends { name: string }>(list: T[], name: string | null | undefined): T | undefined {
  const n = (name ?? '').trim().toLowerCase();
  if (!n) return undefined;
  const exact = list.find(x => x.name.trim().toLowerCase() === n);
  if (exact) return exact;
  const close = list.filter(x => x.name.toLowerCase().includes(n));
  return close.length === 1 ? close[0] : undefined;
}

/** Pasted text only carries names. Look up the Taskmandu staff and project ids, so the saved task is linked, not just labelled. */
export function resolveTaskIds(task: PmMilestoneTask, employees: Employee[], projects: Project[]): PmMilestoneTask {
  const out: PmMilestoneTask = { ...task };
  if (!out.owner_id && out.owner_name) { const e = matchByName(employees, out.owner_name); if (e) { out.owner_id = e.employeeId; out.owner_name = e.name; } }
  if (!out.project_id && out.project_name) { const pr = matchByName(projects, out.project_name); if (pr) { out.project_id = pr._id; out.project_name = pr.name; } }
  if (out.subtasks) out.subtasks = out.subtasks.map(st => {
    if (st.owner_id || !st.owner_name) return st;
    const e = matchByName(employees, st.owner_name);
    return e ? { ...st, owner_id: e.employeeId, owner_name: e.name } : st;
  });
  return out;
}

function subtasksOf(s: string, warn: string[]): PmMilestoneSubtask[] {
  return s.split('\n').flatMap(line => {
    const [title, owner, due] = line.replace(/^\s*(?:[-*•]|\d+[.)])?\s*(?:\[[ xX]\]\s*)?/, '').split('|').map(p => p.trim());
    if (!title || /^<.*>$/.test(title)) return [];
    const ownerName = clean(owner);
    return [{ title: cap(title, 200), owner_name: ownerName ? cap(ownerName, 160) : null, due_date: dateValue(due, `Subtask "${title}" due`, warn) }];
  }).slice(0, 50);
}

/** Only the task fields that were actually written. Accepts the TASK block labels (Responsible, Checklist) too. */
function taskFieldsOf(f: Record<string, string>, warn: string[]): { description?: string; task: PmMilestoneTask } {
  const task: PmMilestoneTask = {};
  const owner = f.owner || f.responsible;
  if (owner) task.owner_name = cap(owner, 160);
  if (f.project) task.project_name = cap(f.project, 200);
  if (f.priority) {
    const p = enumValue(f.priority.replace(/^urgent$/i, 'critical'), ['low', 'medium', 'high', 'critical'] as const, 'medium', 'Priority', warn);
    task.priority = (p[0].toUpperCase() + p.slice(1)) as TaskPriority;
  }
  const due = dateValue(f.due, 'Due', warn);
  if (due) task.due_date = due;
  if (f.estimate) {
    const hours = parseFloat(f.estimate);
    if (hours >= 0 && hours <= 1000) task.estimate_hours = hours;
    else warn.push(`Estimate: "${f.estimate}" is not a number of hours, left empty.`);
  }
  if (f.dependencies) task.dependencies = cap(f.dependencies, 2000);
  if (f.notes) task.notes = cap(f.notes, 3000);
  const subtasks = subtasksOf(f.subtasks || f.checklist || '', warn);
  if (subtasks.length) task.subtasks = subtasks;
  return { ...(f.description ? { description: cap(f.description, 12000) } : {}), task };
}

/* ---------------- whole-template import ---------------- */

export type ImportTask = { title: string; description: string | null; responsible: string | null; due_date: string | null; dependencies: string | null; priority: PmOperationPriority; notes: string | null; checklist: { text: string; done: boolean }[] };
export type ImportMilestone = { title: string; target_date: string | null; status: (typeof MILESTONE_STATUSES)[number]; success_measure: string | null; description?: string; task_details: PmMilestoneTask };
export type ImportPlan = {
  title: string; priority: PmOperationPriority; start_date: string | null; target_date: string | null;
  objective: string | null; background: string | null; proposed_approach: string | null; expected_outcomes: string | null; risks: string | null; resource_requirements: string | null;
  milestones: ImportMilestone[]; tasks: ImportTask[];
};
export type ImportGoal = { title: string; business: string; goal_type: PmOperationGoalType; priority: PmOperationPriority; start_date: string | null; target_date: string | null; status: (typeof GOAL_STATUSES)[number]; description: string | null; source_notes: string | null; plans: ImportPlan[] };
export type ImportScreen = { title: string; description: string | null; requirements: string | null };
export type ImportSystem = { name: string; business: string; system_type: (typeof SYSTEM_TYPES)[number]; purpose: string | null; structure: ImportScreen[]; references: { url: string; title?: string; notes?: string }[]; ideas: string[]; discussion_notes: string | null };
export type ParsedImport = { business: string; goals: ImportGoal[]; loosePlans: ImportPlan[]; systems: ImportSystem[]; warnings: string[] };

const HEAD = /^#{1,6}\s*(GOAL|PLAN|MILESTONE|TASK|SYSTEM|SCREEN|PAGE)\s*:\s*(.*)$/i;
type Block = { kind: string; title: string; lines: string[] };

function splitBlocks(text: string): { pre: string[]; blocks: Block[] } {
  const pre: string[] = []; const blocks: Block[] = []; let fence = false; // fence lines themselves are dropped
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (/^\s*(`{3,}|~{3,})/.test(line)) { fence = !fence; continue; } // ignore the wrapping code fence the AI adds
    const m = line.match(HEAD);
    if (m) { blocks.push({ kind: m[1].toUpperCase(), title: m[2].trim(), lines: [] }); continue; }
    (blocks.length ? blocks[blocks.length - 1].lines : pre).push(line);
  }
  return { pre, blocks };
}

const PLAN_KEYS = ['priority', 'start', 'target', 'objective', 'background', 'approach', 'outcomes', 'risks', 'resources'];

function planFrom(b: Block, warn: string[]): ImportPlan {
  const f = readFields(b.lines, PLAN_KEYS);
  const label = `Plan "${b.title}"`;
  const [start, target] = orderedDates(dateValue(f.start, `${label} start`, warn), dateValue(f.target, `${label} target`, warn), label, warn);
  return {
    title: cap(b.title, 200), priority: enumValue(f.priority, PRIORITIES, 'high', `${label} priority`, warn), start_date: start, target_date: target,
    objective: cap(f.objective || '', 12000) || null, background: cap(f.background || '', 20000) || null, proposed_approach: cap(f.approach || '', 30000) || null,
    expected_outcomes: cap(f.outcomes || '', 20000) || null, risks: cap(f.risks || '', 20000) || null, resource_requirements: cap(f.resources || '', 20000) || null,
    milestones: [], tasks: [],
  };
}

export function parseImport(text: string): ParsedImport {
  const warnings: string[] = [];
  const { pre, blocks } = splitBlocks(text);
  const business = clean(pre.join('\n').match(/^\s*BUSINESS\s*:\s*(.*)$/im)?.[1]);
  const result: ParsedImport = { business, goals: [], loosePlans: [], systems: [], warnings };
  let goal: ImportGoal | null = null; let plan: ImportPlan | null = null; let system: ImportSystem | null = null;

  let openMilestone: ImportMilestone | null = null;

  for (const b of blocks) {
    if (b.kind !== 'MILESTONE' && b.kind !== 'TASK') openMilestone = null;
    if (isPlaceholderTitle(b.title)) { warnings.push(`A ${b.kind} block still has the placeholder title and was skipped.`); if (b.kind === 'GOAL') { goal = null; plan = null; } if (b.kind === 'PLAN') plan = null; if (b.kind === 'SYSTEM') system = null; continue; }
    if (b.kind === 'GOAL') {
      const f = readFields(b.lines, ['type', 'priority', 'start', 'target', 'status', 'description', 'notes', 'business']);
      const label = `Goal "${b.title}"`;
      const [start, target] = orderedDates(dateValue(f.start, `${label} start`, warnings), dateValue(f.target, `${label} target`, warnings), label, warnings);
      goal = { title: cap(b.title, 200), business: f.business || business, goal_type: enumValue(f.type, GOAL_TYPES, 'business_goal', `${label} type`, warnings), priority: enumValue(f.priority, PRIORITIES, 'high', `${label} priority`, warnings), start_date: start, target_date: target, status: enumValue(f.status, GOAL_STATUSES, 'active', `${label} status`, warnings), description: cap(f.description || '', 12000) || null, source_notes: cap(f.notes || '', 10000) || null, plans: [] };
      result.goals.push(goal); plan = null; system = null;
    } else if (b.kind === 'PLAN') {
      plan = planFrom(b, warnings);
      (goal ? goal.plans : result.loosePlans).push(plan); system = null;
    } else if (b.kind === 'MILESTONE' || b.kind === 'TASK') {
      if (!plan) { warnings.push(`Task "${b.title}" is not under a PLAN and was skipped.`); continue; }
      const f = readFields(b.lines, ['target', 'status', 'success', ...TASK_KEYS]); const label = `Task "${b.title}"`;
      const { description, task } = taskFieldsOf(f, warnings);
      if (b.kind === 'TASK' && openMilestone) {
        // Older notes wrote a TASK under each MILESTONE: it completes that item instead of adding a second one.
        openMilestone.description ??= description;
        openMilestone.task_details = { ...task, ...openMilestone.task_details };
        openMilestone.target_date ??= task.due_date ?? null;
        openMilestone = null;
        continue;
      }
      const item: ImportMilestone = { title: cap(b.title, 200), target_date: dateValue(f.target, `${label} target`, warnings) ?? task.due_date ?? null, status: enumValue(f.status, MILESTONE_STATUSES, 'planned', `${label} status`, warnings), success_measure: cap(f.success || '', 12000) || null, description, task_details: task };
      plan.milestones.push(item);
      openMilestone = b.kind === 'MILESTONE' ? item : null;
    } else if (b.kind === 'SYSTEM') {
      const f = readFields(b.lines, ['type', 'purpose', 'references', 'ideas', 'discussion', 'business']);
      system = { name: cap(b.title, 200), business: f.business || business, system_type: enumValue(f.type?.replace(/^admin\s*dashboard$|^dashboard$/i, 'admin_dashboard'), SYSTEM_TYPES, 'admin_dashboard', `System "${b.title}" type`, warnings), purpose: cap(f.purpose || '', 12000) || null, structure: [], references: referencesOf(f.references || '', warnings).slice(0, 100), ideas: bulletLines(f.ideas || '').map(i => cap(i, 3000)).slice(0, 100), discussion_notes: cap(f.discussion || '', 50000) || null };
      result.systems.push(system); goal = null; plan = null;
    } else if (b.kind === 'SCREEN' || b.kind === 'PAGE') {
      if (!system) { warnings.push(`${b.kind} "${b.title}" is not under a SYSTEM and was skipped.`); continue; }
      const f = readFields(b.lines, ['description', 'requirements', 'references', 'ideas', 'discussion']);
      system.structure.push({ title: cap(b.title, 200), description: cap(f.description || '', 12000) || null, requirements: cap(f.requirements || '', 20000) || null });
      // References / Ideas / Discussion written after the last screen belong to the system.
      if (f.references) system.references.push(...referencesOf(f.references, warnings));
      if (f.ideas) system.ideas.push(...bulletLines(f.ideas));
      if (f.discussion) system.discussion_notes = [system.discussion_notes, f.discussion].filter(Boolean).join('\n\n');
    }
  }
  if (!result.goals.length && !result.loosePlans.length && !result.systems.length) warnings.push('Nothing to create yet: fill in at least one GOAL, PLAN or SYSTEM block.');
  return result;
}

export function importCounts(p: ParsedImport) {
  const plans = [...p.goals.flatMap(g => g.plans), ...p.loosePlans];
  return { goals: p.goals.length, plans: plans.length, milestones: plans.reduce((n, x) => n + x.milestones.length, 0), tasks: plans.reduce((n, x) => n + x.tasks.length, 0), systems: p.systems.length, screens: p.systems.reduce((n, s) => n + s.structure.length, 0) };
}

/* ---------------- matching what already exists ---------------- */

/** Titles that differ only by case, spacing or punctuation are the same title. */
export const titleKey = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export type ImportMatch = {
  goals: Map<ImportGoal, PmOperationGoal>;
  plans: Map<ImportPlan, PmOperationPlan>;
  /** Tasks that must not be created again, with the place each one already is. */
  duplicates: Map<ImportMilestone, string>;
  newGoals: number; newPlans: number; newTasks: number;
};

/** Finds the goals and plans a template should add to, and the tasks it must leave out. */
export function matchExisting(parsed: ParsedImport, businesses: PmBusiness[], goals: PmOperationGoal[], plans: PmOperationPlan[]): ImportMatch {
  const match: ImportMatch = { goals: new Map(), plans: new Map(), duplicates: new Map(), newGoals: 0, newPlans: 0, newTasks: 0 };
  const bizId = (name: string) => findBusiness(name, businesses)?.id ?? null;
  const sameBiz = (a: number | null | undefined, b: number | null) => a == null || b == null || a === b;
  // Active records first, so an archived namesake is only used when there is nothing else.
  const pick = <T extends { archived_at?: string | null }>(list: T[]) => list.find(x => !x.archived_at) ?? list[0];
  const open = plans.filter(p => p.status !== 'rejected' && !(p.status === 'archived' && !p.archived_at));
  const seen: { key: string; biz: number | null; where: string }[] = plans.flatMap(p => [...(p.roadmap_items ?? []), ...(p.proposed_tasks ?? [])]
    .map(t => ({ key: titleKey(t.title), biz: p.business_id ?? null, where: `plan "${p.title}"` })));

  const planTasks = (p: ImportPlan, biz: number | null) => {
    for (const m of p.milestones) {
      const key = titleKey(m.title);
      const hit = seen.find(s => s.key === key && sameBiz(s.biz, biz));
      if (hit) match.duplicates.set(m, hit.where);
      else { match.newTasks++; seen.push({ key, biz, where: 'this template' }); }
    }
  };

  const newGoalTitles = new Set<string>();
  for (const g of parsed.goals) {
    const biz = bizId(g.business);
    const goal = pick(goals.filter(x => titleKey(x.title) === titleKey(g.title) && sameBiz(x.business_id, biz)));
    if (goal) match.goals.set(g, goal);
    else if (!newGoalTitles.has(titleKey(g.title))) { newGoalTitles.add(titleKey(g.title)); match.newGoals++; }
    for (const p of g.plans) {
      const plan = goal && pick(open.filter(x => titleKey(x.title) === titleKey(p.title) && (x.goal_id === goal.id || (x.goal_ids ?? []).includes(goal.id))));
      if (plan) match.plans.set(p, plan); else match.newPlans++;
      planTasks(p, goal?.business_id ?? biz);
    }
  }
  for (const p of parsed.loosePlans) {
    const biz = bizId(parsed.business);
    const plan = pick(open.filter(x => titleKey(x.title) === titleKey(p.title) && sameBiz(x.business_id, biz)));
    if (plan) match.plans.set(p, plan); else match.newPlans++;
    planTasks(p, biz);
  }
  return match;
}

/* ---------------- single-form fill ---------------- */

/** Fields present in pasted text, keyed by label. A "# GOAL: title" style heading is accepted as the title. */
function formFields(text: string, keys: string[]): Record<string, string> {
  const { pre, blocks } = splitBlocks(text);
  const lines = [...pre, ...blocks.flatMap(b => [`Title: ${b.title}`, ...b.lines])];
  const f = readFields(lines, keys);
  if (f.title !== undefined && isPlaceholderTitle(f.title)) delete f.title;
  return f;
}

export type FillResult<T> = { patch: Partial<T>; filled: string[]; warnings: string[] };

const byTitle = <T extends { title: string }>(list: T[], name: string) => list.find(x => x.title.trim().toLowerCase() === name.trim().toLowerCase());

export function fillGoalForm(text: string, businesses: PmBusiness[]) {
  const w: string[] = []; const f = formFields(text, ['title', 'business', 'type', 'priority', 'start', 'target', 'status', 'description', 'notes']);
  const patch: Record<string, string> = {};
  if (f.title) patch.title = cap(f.title, 200);
  if (f.business) { const b = findBusiness(f.business, businesses); if (b) patch.business_id = String(b.id); else w.push(`Business "${f.business}" was not found.`); }
  if (f.type) patch.goal_type = enumValue(f.type, GOAL_TYPES, 'business_goal', 'Type', w);
  if (f.priority) patch.priority = enumValue(f.priority, PRIORITIES, 'high', 'Priority', w);
  if (f.status) patch.status = enumValue(f.status, GOAL_STATUSES, 'active', 'Status', w);
  const s = dateValue(f.start, 'Start', w); const t = dateValue(f.target, 'Target', w);
  if (s) patch.start_date = s; if (t) patch.target_date = t;
  if (f.description) patch.description = f.description; if (f.notes) patch.source_notes = f.notes;
  return { patch, filled: Object.keys(patch), warnings: w };
}

export function fillPlanForm(text: string, businesses: PmBusiness[], goals: { id: number; title: string }[]) {
  const w: string[] = []; const f = formFields(text, ['title', 'business', 'goal', 'priority', 'start', 'target', 'objective', 'background', 'approach', 'outcomes', 'risks', 'resources']);
  const patch: Record<string, string | string[]> = {};
  if (f.title) patch.title = cap(f.title, 200);
  if (f.business) { const b = findBusiness(f.business, businesses); if (b) patch.business_id = String(b.id); else w.push(`Business "${f.business}" was not found.`); }
  if (f.goal) { const g = byTitle(goals, f.goal); if (g) { patch.goal_id = String(g.id); patch.goal_ids = [String(g.id)]; } else w.push(`Goal "${f.goal}" was not found.`); }
  if (f.priority) patch.priority = enumValue(f.priority, PRIORITIES, 'high', 'Priority', w);
  const s = dateValue(f.start, 'Start', w); const t = dateValue(f.target, 'Target', w);
  if (s) patch.start_date = s; if (t) patch.target_date = t;
  if (f.objective) patch.objective = f.objective; if (f.background) patch.background = f.background; if (f.approach) patch.proposed_approach = f.approach;
  if (f.outcomes) patch.expected_outcomes = f.outcomes; if (f.risks) patch.risks = f.risks; if (f.resources) patch.resource_requirements = cap(f.resources, 20000);
  return { patch, filled: Object.keys(patch), warnings: w };
}

export function fillMilestoneForm(text: string, goals: { id: number; title: string }[]) {
  const w: string[] = [];
  const keys = ['title', 'goal', 'target', 'status', 'success', ...TASK_KEYS];
  // Pasted "### MILESTONE" + "### TASK" notes: the milestone keeps its title, the task supplies the rest.
  const { blocks } = splitBlocks(text);
  const mi = blocks.findIndex(b => b.kind === 'MILESTONE' || b.kind === 'TASK');
  let f: Record<string, string>;
  if (mi >= 0) {
    const task = blocks[mi].kind === 'MILESTONE' && blocks[mi + 1]?.kind === 'TASK' ? readFields(blocks[mi + 1].lines, TASK_KEYS) : {};
    f = { ...task, ...readFields(blocks[mi].lines, keys) };
    if (!isPlaceholderTitle(blocks[mi].title)) f.title = blocks[mi].title;
  } else f = formFields(text, keys);
  const patch: Record<string, string> = {};
  if (f.title) patch.title = cap(f.title, 200);
  if (f.goal) { const g = byTitle(goals, f.goal); if (g) patch.goal_id = String(g.id); else w.push(`Goal "${f.goal}" was not found.`); }
  const t = dateValue(f.target, 'Target', w); if (t) patch.target_date = t;
  if (f.status) patch.status = enumValue(f.status, MILESTONE_STATUSES, 'planned', 'Status', w);
  if (f.success) patch.success_measure = f.success;
  const { description, task } = taskFieldsOf(f, w);
  if (description) patch.description = description;
  return { patch, task, filled: [...Object.keys(patch), ...Object.keys(task)], warnings: w };
}

export function fillSystemForm(text: string, businesses: PmBusiness[]) {
  const w: string[] = [];
  // Name/Business/Type/Purpose lines come first, SCREEN blocks after.
  const { pre, blocks } = splitBlocks(text);
  const f = readFields([...pre, ...blocks.filter(b => b.kind === 'SYSTEM').flatMap(b => [`Name: ${b.title}`, ...b.lines])], ['name', 'business', 'type', 'purpose', 'references', 'ideas', 'discussion']);
  const patch: Record<string, unknown> = {};
  const name = clean(f.name); if (name && !isPlaceholderTitle(name)) patch.name = cap(name, 200);
  if (f.business) { const b = findBusiness(f.business, businesses); if (b) patch.business_id = b.id; else w.push(`Business "${f.business}" was not found.`); }
  if (f.type) patch.system_type = enumValue(f.type.replace(/^admin\s*dashboard$|^dashboard$/i, 'admin_dashboard'), SYSTEM_TYPES, 'admin_dashboard', 'Type', w);
  if (f.purpose) patch.purpose = f.purpose;
  const screens = blocks.filter(b => b.kind === 'SCREEN' || b.kind === 'PAGE').filter(b => !isPlaceholderTitle(b.title)).map(b => { const x = readFields(b.lines, ['description', 'requirements', 'references', 'ideas', 'discussion']); return { b, x }; });
  if (screens.length) patch.structure = screens.map(({ b, x }) => ({ title: cap(b.title, 200), description: x.description || '', requirements: x.requirements || '' }));
  const lastTail = screens.length ? screens[screens.length - 1].x : {};
  const refs = f.references || lastTail.references; const ideas = f.ideas || lastTail.ideas; const disc = f.discussion || lastTail.discussion;
  if (refs) patch.references = referencesOf(refs, w); if (ideas) patch.ideas = bulletLines(ideas); if (disc) patch.discussion_notes = disc;
  return { patch, filled: Object.keys(patch), warnings: w };
}


// ---- Proposals (paste to fill the proposal form) ----
export const PROPOSAL_TYPES = ['project', 'feature', 'budget', 'hiring', 'process', 'marketing', 'other'] as const;
export const PROPOSAL_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;

export const PROPOSAL_TEMPLATE = `Title: <short proposal title>
Business: <business name, or blank>
Type: ${PROPOSAL_TYPES.join(' | ')}
Priority: ${PROPOSAL_PRIORITIES.join(' | ')}
Approvers: boss | business owner | both
Prepared by: <your name>
Budget: <amount in AUD, numbers only>
Hours: <estimated hours>
Start: YYYY-MM-DD
Target: YYYY-MM-DD
Decision due: YYYY-MM-DD
Summary:
<2 to 4 sentences the reader can decide from>
Problem:
<what is wrong or missing today, and who it affects>
Solution:
<what you propose to do and how>
Deliverables:
<what will be delivered, one per line>
Benefit:
<what the business gains, in plain words>
Risks:
<what could go wrong and what happens if nothing is done>
`;

export function fillProposalForm(text: string, businesses: PmBusiness[]) {
  const w: string[] = [];
  const f = formFields(text, ['title', 'business', 'type', 'priority', 'approvers', 'prepared by', 'budget', 'hours', 'start', 'target', 'decision due', 'summary', 'problem', 'solution', 'deliverables', 'benefit', 'risks']);
  const patch: Record<string, string | number | string[] | null> = {};
  if (f.title) patch.title = cap(f.title, 200);
  if (f.business) { const b = findBusiness(f.business, businesses); if (b) patch.business_id = b.id; else w.push(`Business "${f.business}" was not found.`); }
  if (f.type) patch.proposal_type = enumValue(f.type, PROPOSAL_TYPES, 'project', 'Type', w);
  if (f.priority) patch.priority = enumValue(f.priority, PROPOSAL_PRIORITIES, 'medium', 'Priority', w);
  if (f.approvers) {
    const t = f.approvers.toLowerCase();
    const roles = [/boss/.test(t) || /both/.test(t) ? 'boss' : '', /owner/.test(t) || /both/.test(t) ? 'business_owner' : ''].filter(Boolean);
    if (roles.length) patch.audience = roles; else w.push(`Approvers: "${f.approvers}" is not boss, business owner or both.`);
  }
  if (f['prepared by']) patch.prepared_by = cap(f['prepared by'], 160);
  if (f.budget) { const n = parseFloat(f.budget.replace(/[^0-9.]/g, '')); if (Number.isFinite(n) && n >= 0) patch.budget_amount = String(n); else w.push(`Budget: "${f.budget}" is not a number, left empty.`); }
  if (f.hours) { const n = parseInt(f.hours.replace(/[^0-9]/g, ''), 10); if (Number.isFinite(n) && n >= 0) patch.estimated_hours = String(n); else w.push(`Hours: "${f.hours}" is not a number, left empty.`); }
  const s = dateValue(f.start, 'Start', w); const t = dateValue(f.target, 'Target', w); const d = dateValue(f['decision due'], 'Decision due', w);
  if (s) patch.start_date = s; if (t) patch.target_date = t; if (d) patch.decision_due = d;
  if (f.summary) patch.summary = cap(f.summary, 5000);
  if (f.problem) patch.problem = cap(f.problem, 20000);
  if (f.solution) patch.proposed_solution = cap(f.solution, 30000);
  if (f.deliverables) patch.deliverables = cap(f.deliverables, 20000);
  if (f.benefit) patch.expected_benefit = cap(f.benefit, 20000);
  if (f.risks) patch.risks = cap(f.risks, 20000);
  return { patch, filled: Object.keys(patch), warnings: w };
}
