import { blankSubtask, blankTicket, type EditableTicket } from './briefHeuristics';
import type { Employee, Project, TaskPriority } from '../types/pm';

/** The starter template: copy it to an AI chatbot, give it your idea or notes, and paste its answer back in. */
export const TASK_NOTE_TEMPLATE = `Write the tasks below in exactly this format. One block per task. Leave a line out if unknown.

TASK 1
Title: Short, clear task name
Project: Exact project name in Taskmandu
Assignee: Person's full name
Priority: Low | Medium | High | Critical
Due: 14 Dec 2026
Hours: 6
Description: What needs doing, why, and what "done" looks like.
Subtasks:
- Build: First step | Person's full name | 12 Dec 2026
- Test: Second step | Person's full name | 13 Dec 2026

TASK 2
Title: ...`;

const LABELS: Record<string, string> = {
  title: 'title', task: 'title', name: 'title',
  project: 'project', business: 'project',
  assignee: 'assignee', owner: 'assignee', 'assigned to': 'assignee', person: 'assignee',
  priority: 'priority',
  due: 'due', 'due date': 'due', deadline: 'due',
  hours: 'hours', estimate: 'hours', 'estimated hours': 'hours', time: 'hours',
  description: 'description', details: 'description', requirement: 'description', notes: 'description',
  subtasks: 'subtasks', 'sub-tasks': 'subtasks', 'sub tasks': 'subtasks', 'action items': 'subtasks',
};
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

export function parseNoteDate(raw: string): string {
  const s = raw.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, '$1');
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[\s\-\/]+([a-z]{3})[a-z]*[\s\-\/,]*(\d{2,4})?/); if (m && MONTHS.includes(m[2])) return iso(m[3] ? (+m[3] < 100 ? 2000 + +m[3] : +m[3]) : new Date().getFullYear(), MONTHS.indexOf(m[2]) + 1, +m[1]);
  m = s.match(/^([a-z]{3})[a-z]*\s+(\d{1,2}),?\s*(\d{4})?/); if (m && MONTHS.includes(m[1])) return iso(m[3] ? +m[3] : new Date().getFullYear(), MONTHS.indexOf(m[1]) + 1, +m[2]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (m) return iso(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2], +m[1]); // Australian day/month/year
  return '';
}

const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
function findPerson(name: string, people: Employee[]): Employee | undefined {
  const n = norm(name); if (!n) return undefined;
  const exact = people.find((p) => norm(p.name) === n); if (exact) return exact;
  const first = people.filter((p) => norm(p.name).split(' ')[0] === n.split(' ')[0] && (n.split(' ').length === 1 || norm(p.name).includes(n.split(' ')[1].slice(0, 2))));
  return first.length === 1 ? first[0] : undefined;
}
function findProject(name: string, projects: Project[]): Project | undefined {
  const n = norm(name); if (!n) return undefined;
  return projects.find((p) => norm(p.name) === n) ?? projects.find((p) => norm(p.name).includes(n) || n.includes(norm(p.name)));
}
const priority = (v: string): TaskPriority => { const s = norm(v); return s.startsWith('crit') ? 'Critical' : s.startsWith('h') ? 'High' : s.startsWith('l') ? 'Low' : 'Medium'; };

export type ParsedNote = { tickets: EditableTicket[]; warnings: string[]; projectTexts: string[]; subHours: (number | null)[][] };

/** Turns a pasted note in the template format into prefilled tickets. Anything it cannot match is left empty and reported. */
export function parseTaskNote(text: string, employees: Employee[], projects: Project[], fallbackDue = ''): ParsedNote {
  const warnings: string[] = [];
  type Raw = { title: string; project: string; assignee: string; priority: string; due: string; hours: string; desc: string[]; subs: string[] };
  const blank = (): Raw => ({ title: '', project: '', assignee: '', priority: '', due: '', hours: '', desc: [], subs: [] });
  const raws: Raw[] = []; let cur = null as Raw | null; let field = '';
  const start = () => { cur = blank(); raws.push(cur); field = ''; };

  // Ignore any intro text (for example the AI's chat reply or the template's instructions) before the first TASK heading.
  const all = text.replace(/\r/g, '').split('\n');
  const isHead = (l: string) => /^\s*(?:#+\s*)?\**(?:task|ticket|work item)\s*#?\d*\**\s*(?:[:.\-–—]|$)/i.test(l);
  const first = all.findIndex(isHead);
  const nextIsTask = (from: number) => { for (let j = from + 1; j < all.length; j++) { if (all[j].trim()) return isHead(all[j]); } return false; };
  let group = ''; // a "PROJECT: name" heading above a run of tasks applies to every task below it
  for (let li = 0; li < all.length; li++) {
    const line0 = all[li]; const line = line0.replace(/\*\*/g, '').trimEnd(); const t = line.trim();
    const gm = t.match(/^(?:#+\s*)?project\s*[:\-–—]\s*(.+)$/i);
    if (gm && nextIsTask(li) && (!cur || cur.project !== '' || /^PROJECT\b/.test(t))) { group = gm[1].trim(); continue; }
    if (first > 0 && li < first) continue;
    if (!t) { if (field === 'description' && cur) cur.desc.push(''); continue; }
    const head = t.match(/^(?:#+\s*)?(?:task|ticket|work item)\s*#?\d*\s*[:.\-–—]?\s*(.*)$/i);
    if (head && !/^(title|project|assignee|priority|due|hours|description|subtasks)\s*:/i.test(t) && /^(?:#+\s*)?(?:task|ticket|work item)\s*#?\d*(\s*[:.\-–—]|\s*$)/i.test(t)) { start(); cur!.project = group; if (head[1]) cur!.title = head[1]; continue; }
    const kv = t.match(/^[-•*]?\s*([A-Za-z][A-Za-z \-]{1,18}?)\s*:\s*(.*)$/);
    const key = kv ? LABELS[kv[1].trim().toLowerCase()] : undefined;
    if (kv && key && !(field === 'subtasks' && /^[-•*\d]/.test(t) && key !== 'subtasks' && false)) {
      if (!cur) start();
      field = key; const v = kv[2].trim(); const c = cur!;
      if (key === 'description') c.desc.push(v); else if (key === 'subtasks') { if (v) c.subs.push(v); } else (c as any)[key === 'hours' ? 'hours' : key] = v;
      continue;
    }
    if (!cur) start();
    if (field === 'subtasks' || (field !== 'description' && /^[-•*]\s+|^\d+[.)]\s+/.test(t))) { cur!.subs.push(t.replace(/^[-•*]\s+|^\d+[.)]\s+/, '')); field = 'subtasks'; continue; }
    if (field === 'description' || !cur!.title) { if (!cur!.title && field !== 'description') cur!.title = t; else cur!.desc.push(t); continue; }
    cur!.desc.push(t);
  }

  const subHoursAll: (number | null)[][] = [];
  const kept = raws.filter((r) => r.title || r.desc.length || r.subs.length);
  const tickets = kept.map((r, i) => {
    const label = `Task ${i + 1}${r.title ? ` (${r.title.slice(0, 40)})` : ''}`;
    const proj = findProject(r.project, projects); const who = findPerson(r.assignee, employees);
    if (r.project && !proj) warnings.push(`${label}: project "${r.project}" is not in Taskmandu. Pick it in the form.`);
    if (r.assignee && !who) warnings.push(`${label}: "${r.assignee}" is not in the Taskmandu staff list. Pick the assignee in the form.`);
    const due = r.due ? parseNoteDate(r.due) : ''; if (r.due && !due) warnings.push(`${label}: could not read the due date "${r.due}".`);
    const hrs = parseFloat(r.hours.replace(/[^\d.]/g, ''));
    const hoursOf: (number | null)[] = [];
    const subtasks = r.subs.map((s) => {
      let [stitle, sp, sd] = s.split('|').map((x) => x.trim()); const hm = (stitle ?? '').match(/\s[-–—]\s*(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?$/i); if (hm) stitle = stitle.slice(0, hm.index).trim(); hoursOf.push(hm ? Number(hm[1]) : null); const sw = sp ? findPerson(sp, employees) : undefined;
      if (sp && !sw) warnings.push(`${label}: sub-task person "${sp}" is not in Taskmandu staff.`);
      return blankSubtask({ title: stitle, assigneeId: sw ? String(sw.employeeId) : who ? String(who.employeeId) : '', dueDate: (sd && parseNoteDate(sd)) || due });
    }).filter((s, k) => { if (!s.title) hoursOf[k] = undefined as never; return !!s.title; });
    subHoursAll.push(hoursOf.filter((h) => h !== undefined));
    return blankTicket({
      title: r.title.trim(), description: r.desc.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
      priority: r.priority ? priority(r.priority) : 'Medium', dueDate: due || fallbackDue,
      estimate_hours: Number.isFinite(hrs) ? hrs : '', assigneeId: who ? String(who.employeeId) : '',
      ...(proj ? { projectId: proj._id, projectName: proj.name, projectConfirmed: true } : {}), subtasks,
    });
  });
  if (!tickets.length) warnings.push('Nothing to fill. Start each task with "TASK 1" and use lines like "Title: …".');
  return { tickets, warnings, projectTexts: kept.map((r) => r.project.trim()), subHours: subHoursAll };
}

/** The exact template for a whole week: the same task blocks as the New task form, each naming its Project. */
export const WEEK_NOTE_TEMPLATE = `Write the whole week below in exactly this format. One block per task. Put the exact project name on every task. Leave a line out if unknown.

TASK 1
Title: Short, clear task name
Project: Exact project name
Assignee: Person's full name
Priority: Low | Medium | High | Critical
Due: 14 Dec 2026
Hours: 6
Description: What needs doing, why, and what "done" looks like.
Subtasks:
- Build: First step | Person's full name | 12 Dec 2026
- Test: Second step | Person's full name | 13 Dec 2026

TASK 2
Title: ...
Project: ...`;
