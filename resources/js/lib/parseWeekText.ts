/**
 * Turns one pasted weekly note (WEEKLY PLAN, then PROJECT blocks each with TASK blocks) into a week plus several projects.
 * Reuses parsePlanText for every project block, so the labels and formats are the same as Paste plan on a project.
 */
import { parsePlanText, type PastedPlan, type PastedProject, type PastedTask, type PastedWeek } from './parsePlanText';
import type { Staff } from './pmPlan';

export const WEEK_TEMPLATE = `WEEKLY PLAN
Name:
Start:
End:
Notes:

PROJECT
Name:
Budget:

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
Hours: 3

PROJECT
Name:

TASK 1 - Task title here
Owner:
Due:
Hours: 2
`;

export const WEEK_EXAMPLE = `WEEKLY PLAN
Name: Week of 14 Dec
Start: 14 Dec 2026
End: 19 Dec 2026

PROJECT: adxps
TASK 1 - Fix login screen
Owner: Ashim
Priority: High
Due: 16 Dec 2026
Subtasks:
- Build: Fix validation - 3h
- QA: Test on mobile - 1h

TASK 2 - Export report to CSV
Owner: Sita
Hours: 4

PROJECT: Maison Eclat
TASK 1 - Homepage banner
Owner: Sita
Due: 18 Dec 2026
Hours: 2
`;

export type WeekPasteProject = { project: PastedProject; tasks: PastedTask[]; notes: string[] };
export type WeekPaste = { week: PastedWeek | null; projects: WeekPasteProject[]; notes: string[] };

const HEAD = /^project(?:\s*details)?\s*(?:[:\-–—]\s*(.+?))?\s*:?$/i;

export function parseWeekText(input: string, people: Staff[], now: Date = new Date()): WeekPaste {
  const header: string[] = []; const segs: string[][] = [];
  for (const raw of input.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\*\*|__|`/g, '').replace(/^\s*#+\s*/, '').trim();
    const m = line.match(HEAD);
    if (m && /^project/i.test(line)) { segs.push(m[1] ? [`Name: ${m[1]}`] : []); continue; }
    (segs.length ? segs[segs.length - 1] : header).push(raw);
  }
  const notes: string[] = [];
  const week = header.some((l) => l.trim()) ? parsePlanText(header.join('\n'), people, now).week : null;
  const projects: WeekPasteProject[] = [];
  segs.forEach((lines, i) => {
    const r: PastedPlan = parsePlanText(lines.join('\n'), people, now);
    if (!r.tasks.length && !Object.keys(r.project).length) return;
    if (!r.project.name) notes.push(`Project block ${i + 1} has no name, so choose its project below.`);
    projects.push({ project: r.project, tasks: r.tasks, notes: r.notes.filter((n) => !n.startsWith('Nothing to import')) });
  });
  if (!projects.length) notes.push('Nothing to import. Start from the template: WEEKLY PLAN, then PROJECT blocks with TASK blocks.');
  return { week, projects, notes };
}
