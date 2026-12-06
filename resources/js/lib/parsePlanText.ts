/**
 * Turns a pasted plan note (PROJECT / WEEKLY PLAN / TASK blocks) into Plan manager fields.
 * Works like Meeting minutes "Paste notes": every section is optional, labels in any order, markdown is ignored.
 * No AI involved — the same text always gives the same result.
 */
import { parseDate, resolveOwner, type OwnerResult } from './parseMeetingText';
import { PHASES, PRIORITIES, type Staff } from './pmPlan';

export const PLAN_TEMPLATE = `PROJECT
Name:
Type: Internal
Client:
Service:
Prepared for: Management
Budget:
Revenue:
Expenses:
Estimate hours:
Days:
Summary:
Terms:

WEEKLY PLAN
Name:
Start:
End:
Notes:

TASK 1 - Task title here
Owner:
Priority: Medium
Due:
Description:
Subtasks:
- Requirements: - 1h
- Build: - 4h
- QA: - 1h

TASK 2 - Task title here
Owner:
Priority: Medium
Due:
Description:
Hours: 3
`;

export const PLAN_EXAMPLE = `PROJECT
Name: adxps
Budget: 150,000
Summary: Improvements for this month.

WEEKLY PLAN
Name: Week of 7 Dec
Start: 7 Dec 2026
End: 12 Dec 2026

TASK 1 - Fix login screen
Owner: Ashim
Priority: High
Due: 9 Dec 2026
Description: Users cannot log in on mobile.
Subtasks:
- Build: Fix validation - 3h
- QA: Test on mobile - 1h
`;

export type ProjectKey = 'name' | 'kind' | 'client_name' | 'svc' | 'to' | 'budget' | 'rev' | 'exp' | 'estimate_hours' | 'days' | 'sum' | 'terms';
export type PastedProject = Partial<{ name: string; kind: 'internal' | 'client'; client_name: string; svc: string; to: string; budget: number; rev: number; exp: number; estimate_hours: number; days: number; sum: string; terms: string }>;
export type PastedWeek = { name: string; start: string; end: string; notes: string };
export type PastedSub = { phase: string; title: string; hrs: number };
export type PastedTask = { title: string; desc: string; ownerText: string; owner: OwnerResult & { id: string }; due: string; pri: string; subs: PastedSub[] };
export type PastedPlan = { project: PastedProject; week: PastedWeek | null; tasks: PastedTask[]; notes: string[] };

type Block = { fields: Record<string, string[]>; loose: string[] };

const BULLET = /^\s*(?:[-*•·‣▪◦–—]|\d+[.)])\s+/;
const RULE = /^[\s─-╿\-_=*~]{3,}$/;
const TASK_HEAD = /^(?:task|work\s*item)\b\s*#?\s*\d*\s*(?:[:.)\-–—]\s*(.*))?$/i;
const PROJECT_HEAD = /^project(?:\s*details)?\s*:?$/i;
const WEEK_HEAD = /^(?:weekly\s*plan|week\s*plan|plan)\s*:?$/i;
const SKIP_HEAD = /^(?:tasks|work\s*items)\s*:?$/i;
const EMPTY = /^\(?\s*(?:unassigned|not\s*set|not\s*specified|none|n\/a|tbd|untitled|task title here)\s*\)?\.?$/i;

const PROJECT_LABELS: [RegExp, string][] = [
  [/^(?:project\s*)?name$|^project$|^business$/i, 'name'], [/^(?:work\s*)?type$/i, 'kind'], [/^client(?:\s*name)?$/i, 'client_name'],
  [/^service$/i, 'svc'], [/^prepared\s*for$/i, 'to'], [/^budget(?:\s*npr)?$/i, 'budget'], [/^revenue(?:\s*charged)?(?:\s*npr)?$/i, 'rev'],
  [/^(?:direct\s*)?expenses?(?:\s*npr)?$/i, 'exp'], [/^(?:whole[\s-]*project\s*)?estimate(?:d)?(?:\s*hours)?$/i, 'estimate_hours'],
  [/^days(?:\s*to\s*finish)?$/i, 'days'], [/^summary|^scope$/i, 'sum'], [/^(?:assumptions(?:\s*and\s*terms)?|terms)$/i, 'terms'],
];
const WEEK_LABELS: [RegExp, string][] = [[/^(?:plan\s*)?name$|^title$/i, 'name'], [/^start(?:\s*date)?$/i, 'start'], [/^end(?:\s*date)?$/i, 'end'], [/^notes?$/i, 'notes']];
const TASK_LABELS: [RegExp, string][] = [
  [/^title$|^requirement$|^task(?:\s*title)?$/i, 'title'], [/^owner$|^assignee$|^assigned\s*to$|^person$/i, 'owner'], [/^priority$/i, 'pri'],
  [/^due(?:\s*date)?$/i, 'due'], [/^description$|^discussion$|^details?$|^notes?$/i, 'desc'], [/^sub-?tasks?$|^action\s*items?$/i, 'subs'], [/^(?:planned\s*)?(?:hours|estimate)$/i, 'hours'],
];
const MULTI = new Set(['sum', 'terms', 'notes', 'desc', 'subs']);

const clean = (l: string) => l.replace(/\*\*|__|`/g, '').replace(/^\s*#+\s*/, '').trim();

function readBlock(lines: string[], labels: [RegExp, string][]): Block {
  const out: Block = { fields: {}, loose: [] };
  let cur: string | null = null;
  for (const line of lines) {
    if (!line) { if (cur && MULTI.has(cur) && out.fields[cur].length) out.fields[cur].push(''); continue; }
    const m = BULLET.test(line) ? null : line.match(/^([A-Za-z][A-Za-z /-]{1,30}?)\s*[:：]\s*(.*)$/);
    const key = m ? labels.find(([re]) => re.test(m[1].trim()))?.[1] : undefined;
    if (m && key) {
      const v = m[2].trim();
      out.fields[key] = v ? [v] : [];
      cur = !MULTI.has(key) && v ? null : key;
    } else if (cur) {
      out.fields[cur].push(line);
      if (!MULTI.has(cur)) cur = null;
    } else out.loose.push(line);
  }
  return out;
}

const text = (b: Block, k: string) => { const v = (b.fields[k] ?? []).join('\n').trim(); return EMPTY.test(v) ? '' : v; };

/** "NPR 1,50,000", "150000", "1.5 lakh", "20k". Returns null when there is no number. */
export function parseAmount(v: string): number | null {
  const m = v.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(k\b|lakhs?\b|lacs?\b)?/i);
  if (!m) return null;
  const unit = (m[2] ?? '').toLowerCase();
  return Number(m[1]) * (unit === 'k' ? 1000 : unit ? 100000 : 1);
}

function phaseOf(v: string): string | null {
  const t = v.trim().toLowerCase();
  const alias: Record<string, string> = { plan: 'Planning', requirement: 'Requirements', dev: 'Build', development: 'Build', testing: 'Test', 'quality assurance': 'QA', fix: 'Rework', fixes: 'Rework' };
  return PHASES.find((p) => p.toLowerCase() === t) ?? alias[t] ?? null;
}

/** "- Build: Fix validation - 3h", "- QA - 30m", "- Write copy (2 hours)". */
export function parseSubtask(line: string): PastedSub | null {
  let t = line.replace(BULLET, '').replace(/^\[[ xX]?\]\s*/, '').trim();
  if (!t) return null;
  let hrs = 0;
  const h = t.match(/(?:^|[\s(|,:=–—-])(\d+(?:\.\d+)?)\s*(h|hr|hrs|hours?|m|min|mins|minutes?)\s*\)?\s*$/i);
  if (h) {
    hrs = Number(h[1]); if (/^m/i.test(h[2])) hrs = Math.round(hrs / 60 * 100) / 100;
    t = t.slice(0, h.index).replace(/[\s(|,:=–—-]+$/, '').trim();
  }
  let phase = 'Build';
  const p = t.match(/^([A-Za-z ]+?)\s*(?:[:：]|\s[-–—]\s|[-–—]?$)\s*(.*)$/);
  const found = p ? phaseOf(p[1]) : null;
  if (p && found) { phase = found; t = p[2]; }
  t = t.replace(/^[\s:–—-]+|[\s:–—-]+$/g, '').trim();
  // A template line left untouched ("- Build: - 4h" keeps its hours, a line with neither is dropped).
  return t || hrs ? { phase, title: t, hrs } : null;
}

export function parsePlanText(input: string, people: Staff[], now: Date = new Date()): PastedPlan {
  const notes: string[] = [];
  const head: string[] = [], week: string[] = [];
  const taskBlocks: { title: string; lines: string[] }[] = [];
  let target = head, hasWeek = false;

  for (const raw of input.replace(/\r\n?/g, '\n').split('\n')) {
    if (RULE.test(raw)) continue;
    const line = clean(raw);
    const task = line.match(TASK_HEAD);
    if (task) { taskBlocks.push({ title: (task[1] ?? '').trim(), lines: [] }); target = taskBlocks[taskBlocks.length - 1].lines; continue; }
    if (PROJECT_HEAD.test(line)) { target = head; continue; }
    if (WEEK_HEAD.test(line)) { target = week; hasWeek = true; continue; }
    if (SKIP_HEAD.test(line)) continue;
    target.push(line);
  }

  const pb = readBlock(head, PROJECT_LABELS);
  const project: PastedProject = {};
  (['name', 'client_name', 'svc', 'to', 'sum', 'terms'] as const).forEach((k) => { const v = text(pb, k); if (v) project[k] = v; });
  const loose = pb.loose.join('\n').trim();
  if (loose) project.sum = [project.sum, loose].filter(Boolean).join('\n');
  const kind = text(pb, 'kind');
  if (kind) project.kind = /client|external/i.test(kind) ? 'client' : 'internal';
  else if (project.client_name) project.kind = 'client';
  (['budget', 'rev', 'exp', 'estimate_hours', 'days'] as const).forEach((k) => {
    const v = text(pb, k); if (!v) return;
    const n = parseAmount(v);
    if (n === null) notes.push(`Couldn't read the number “${v}” for ${k.replace('_', ' ')}.`); else project[k] = n;
  });

  const date = (v: string, what: string) => { if (!v) return ''; const d = parseDate(v, now); if (!d) notes.push(`Couldn't read the date “${v}” for ${what}.`); return d ?? ''; };

  let weekOut: PastedWeek | null = null;
  if (hasWeek) {
    const wb = readBlock(week, WEEK_LABELS);
    const name = text(wb, 'name'), start = date(text(wb, 'start'), 'plan start'), end = date(text(wb, 'end'), 'plan end');
    const wn = [text(wb, 'notes'), wb.loose.join('\n').trim()].filter(Boolean).join('\n');
    if (name || start || end || wn) weekOut = { name, start, end, notes: wn };
  }

  const employees = people.map((p) => ({ employeeId: p.id, name: p.name, designation: null }));
  const tasks: PastedTask[] = [];
  taskBlocks.forEach((block, i) => {
    const b = readBlock(block.lines, TASK_LABELS);
    const headTitle = EMPTY.test(block.title) ? '' : block.title;
    const title = text(b, 'title') || headTitle;
    const desc = [b.loose.join('\n').trim(), text(b, 'desc')].filter(Boolean).join('\n');
    const subs = (b.fields.subs ?? []).map(parseSubtask).filter((s): s is PastedSub => !!s);
    const total = parseAmount(text(b, 'hours'));
    if (total && !subs.some((s) => s.hrs)) {
      if (subs.length) subs[0].hrs = total; else subs.push({ phase: 'Build', title: '', hrs: total });
    }
    const ownerText = text(b, 'owner');
    const r = resolveOwner(ownerText, employees);
    const id = r.owner ? people.find((p) => p.name === r.owner)?.id ?? '' : '';
    const pri = text(b, 'pri');
    const matched = PRIORITIES.find((p) => p.toLowerCase() === pri.toLowerCase()) ?? (/urgent/i.test(pri) ? 'Critical' : undefined);
    if (pri && !matched) notes.push(`Priority “${pri}” is not one of ${PRIORITIES.join(', ')}, so it is set to Medium.`);
    const due = date(text(b, 'due'), title || `task ${i + 1}`);
    if (!title && !desc && !ownerText && !due && !subs.some((s) => s.title)) return; // an unused template block
    tasks.push({ title: title.slice(0, 200), desc, ownerText, owner: { ...r, id }, due, pri: matched ?? 'Medium', subs });
  });

  if (!tasks.length && !Object.keys(project).length) notes.push('Nothing to import. Start from the template: PROJECT, then TASK 1 - title.');
  return { project, week: weekOut, tasks, notes };
}
