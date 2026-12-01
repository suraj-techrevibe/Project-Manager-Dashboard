import type { ActionItem, MeetingMinutesFull, MeetingWorkItem, MinutesTopic } from '../types/pm';
import { localISO } from './meetingNotes';

export const MEETING_TYPES = ['Weekly sync', 'Client call', 'Planning', 'Review / Retro', 'Daily standup', 'Kick-off', 'Other'];

/** One-tap topic starters, so a normal meeting is mostly clicking. */
export const TOPIC_SUGGESTIONS = ['Status update', 'Blockers', 'Client feedback', 'Timeline / deadlines', 'Scope changes', 'Next steps'];

export const blankTopic = (title = ''): MinutesTopic => ({ title, notes: '', decision: '' });

export function autoTitle(type: string, project: string): string {
  return project.trim() ? `${type} — ${project.trim()}` : type;
}

/** 'YYYY-MM-DD' -> local Date (new Date('YYYY-MM-DD') would be UTC and can show the wrong day). */
function parseISO(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function longDate(iso: string): string {
  return parseISO(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function monthLabel(iso: string): string {
  return parseISO(iso).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export function shortDate(iso: string): string {
  return parseISO(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Due-date shortcuts for action items. */
export function quickDates(): { label: string; value: string }[] {
  const now = new Date();
  const plus = (n: number) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    d.setDate(d.getDate() + n);
    return localISO(d);
  };
  const toFriday = ((5 - now.getDay() + 7) % 7) || 7; // next Friday, never "today"
  return [
    { label: 'Tomorrow', value: plus(1) },
    { label: 'Friday', value: plus(toFriday) },
    { label: '+1 week', value: plus(7) },
    { label: '+2 weeks', value: plus(14) },
  ];
}

/** Topics for an entry. Entries made before the guided form only have the flat fields. */
/** Laravel turns "" into null on the way in, so any text field can come back null. */
export const cleanTopic = (t: Partial<MinutesTopic>): MinutesTopic => ({
  title: t.title ?? '',
  notes: t.notes ?? '',
  decision: t.decision ?? '',
});

/** Topics for an entry. Entries made before the guided form only have the flat fields. */
export function topicsFor(m: {
  topics?: MinutesTopic[] | null;
  agenda_items?: string[] | null;
  discussion?: string | null;
  decisions?: string[] | null;
}): MinutesTopic[] {
  if (m.topics && m.topics.length > 0) return m.topics.map(cleanTopic);
  const out: MinutesTopic[] = (m.agenda_items ?? []).map((t) => blankTopic(t));
  if (m.discussion?.trim()) out.push({ title: 'Discussion', notes: m.discussion.trim(), decision: '' });
  if ((m.decisions ?? []).length > 0) {
    if (out.length === 0) out.push(blankTopic('General'));
    out[out.length - 1] = { ...out[out.length - 1], decision: (m.decisions ?? []).join('; ') };
  }
  return out;
}

/** Drops empty rows and fills the flat columns the rest of the app (and older code) reads. */
export function deriveFields(topics: MinutesTopic[], actionItems: ActionItem[]) {
  const kept = topics
    .map(cleanTopic)
    .map((t, i) => ({ ...t, title: t.title.trim() || (t.notes.trim() || t.decision.trim() ? `Topic ${i + 1}` : '') }))
    .filter((t) => t.title);
  return {
    topics: kept,
    agenda_items: kept.map((t) => t.title),
    discussion: kept.filter((t) => t.notes.trim()).map((t) => `${t.title}\n${t.notes.trim()}`).join('\n\n'),
    decisions: kept.map((t) => t.decision.trim()).filter(Boolean),
    action_items: actionItems
      .filter((a) => (a.task ?? '').trim())
      .map((a) => ({ ...a, task: a.task.trim(), owner: a.owner ?? '' })),
  };
}

interface TextInput {
  title: string;
  meeting_date: string;
  attendees: string[];
  topics: MinutesTopic[];
  action_items: ActionItem[];
  work_items?: MeetingWorkItem[];
}

/** The standard layout, as plain text that pastes cleanly into email or Slack. */
export function minutesToText(m: TextInput): string {
  const f = deriveFields(m.topics, m.action_items);
  const L: string[] = ['MEETING MINUTES', m.title, `Date: ${longDate(m.meeting_date)}`];
  if (m.attendees.length) L.push(`Attendees: ${m.attendees.join(', ')}`);

  if (f.topics.length) {
    L.push('', 'AGENDA');
    f.topics.forEach((t, i) => L.push(`${i + 1}. ${t.title}`));
  }
  const withNotes = f.topics.map((t, i) => ({ t, i })).filter(({ t }) => t.notes.trim());
  if (withNotes.length) {
    L.push('', 'DISCUSSION');
    withNotes.forEach(({ t, i }) => {
      L.push(`${i + 1}. ${t.title}`);
      t.notes.trim().split('\n').forEach((line) => L.push(`   ${line.trim()}`));
    });
  }
  if (f.decisions.length) {
    L.push('', 'DECISIONS');
    f.decisions.forEach((d) => L.push(`• ${d}`));
  }
  if (m.work_items?.length) {
    L.push('', 'WORK ITEMS');
    m.work_items.forEach((w, i) => {
      L.push('', `WORK ITEM ${i + 1}`);
      L.push(`Owner: ${w.owner || 'Unassigned'}`);
      L.push(`Project: ${w.project || '—'}`);
      L.push(`Requirement: ${w.requirement || '—'}`);
      if (w.discussion?.trim()) L.push('Discussion:', ...w.discussion.trim().split('\n').map((line) => `  ${line.trim()}`));
      if (w.action_items?.length) {
        L.push('Action Items:');
        w.action_items.forEach((a, ai) => L.push(`- ${a.task.trim() || '—'}${a.due_date ? ` (due ${shortDate(a.due_date)})` : ''}`));
      }
      L.push(`Due Date: ${w.due_date ? shortDate(w.due_date) : '—'}`);
    });
  } else if (f.action_items.length) {
    L.push('', 'ACTION ITEMS');
    f.action_items.forEach((a, i) => {
      const parts = [a.task.trim(), a.owner?.trim() || 'Unassigned', a.due_date ? `Due ${shortDate(a.due_date)}` : 'No due date'];
      L.push(`${i + 1}. ${parts.join(' — ')}`);
    });
  }
  return L.join('\n');
}

/** Non-blocking nudges shown before saving as final. */
export function minutesWarnings(m: TextInput): string[] {
  const w: string[] = [];
  const f = deriveFields(m.topics, m.action_items);
  if (m.attendees.length === 0) w.push('No attendees added.');
  if (f.topics.length === 0) w.push('No topics added.');
  if (f.action_items.some((a) => !a.owner?.trim())) w.push('Some action items have no owner.');
  if (f.action_items.some((a) => !a.due_date && !a.due_text?.trim())) w.push('Some action items have no due date or timing note.');
  return w;
}

/* ------------------------------------------------------------------ */
/* Standard minutes: Agenda → Discussion → Follow-ups (+ optional tasks) */
/* ------------------------------------------------------------------ */

interface StandardTextInput {
  title: string;
  meeting_date: string;
  attendees: string[];
  topics: MinutesTopic[];
  follow_ups: ActionItem[];
  work_items: MeetingWorkItem[];
}

const followUpLine = (a: ActionItem) =>
  `${a.task.trim()}${a.owner?.trim() ? ` — ${a.owner.trim()}` : ''}${a.due_date ? ` (due ${shortDate(a.due_date)})` : a.due_text?.trim() ? ` (due ${a.due_text.trim()})` : ''}${a.done ? ' [done]' : ''}`;

/** The standard layout the boss reads: header, AGENDA, DISCUSSION, FOLLOW-UPS. Tasks only appear when there are some. */
export function meetingToText(m: StandardTextInput): string {
  const f = deriveFields(m.topics, m.follow_ups);
  const L: string[] = ['MEETING MINUTES', m.title.trim() || '(untitled)', `Date: ${m.meeting_date ? longDate(m.meeting_date) : '(no date)'}`];
  if (m.attendees.length) L.push(`Attendees: ${m.attendees.join(', ')}`);

  L.push('', 'AGENDA');
  if (f.topics.length) f.topics.forEach((t, i) => L.push(`${i + 1}. ${t.title}`));
  else L.push('(none)');

  L.push('', 'DISCUSSION');
  const talked = f.topics.map((t, i) => ({ t, i })).filter(({ t }) => t.notes.trim() || t.decision.trim());
  if (talked.length) {
    talked.forEach(({ t, i }) => {
      L.push(`${i + 1}. ${t.title}`);
      t.notes.trim().split('\n').filter((line) => line.trim()).forEach((line) => L.push(`   ${line.trim()}`));
      if (t.decision.trim()) L.push(`   Decision: ${t.decision.trim()}`);
    });
  } else L.push('(none)');

  L.push('', 'FOLLOW-UPS');
  if (f.action_items.length) f.action_items.forEach((a, i) => L.push(`${i + 1}. ${followUpLine(a)}`));
  else L.push('(none)');

  const tasks = m.work_items.filter(workItemHasContent);
  if (tasks.length) {
    L.push('', 'TASKS (TASKMANDU)');
    tasks.forEach((w, i) => {
      L.push('', `WORK ITEM ${i + 1}`, `Owner: ${w.owner.trim() || '(unassigned)'}`, `Project: ${w.project.trim() || '(not set)'}`, `Requirement: ${w.requirement.trim() || '(not set)'}`);
      if (w.discussion.trim()) L.push('Discussion:', ...w.discussion.trim().split('\n').map((line) => `  ${line.trim()}`));
      const acts = w.action_items.filter((a) => a.task.trim());
      if (acts.length) L.push('Action Items:', ...acts.map((a) => `- ${a.task.trim()}${a.due_date ? ` (due ${shortDate(a.due_date)})` : ''}`));
      L.push(`Due Date: ${w.due_date ? shortDate(w.due_date) : 'Not set'}`);
    });
  }
  return L.join('\n');
}

/** Non-blocking nudges for the Review step. A meeting with no tasks is normal, so tasks are only checked when they exist. */
export function meetingWarnings(m: { attendees: string[]; topics: MinutesTopic[]; follow_ups: ActionItem[]; work_items: MeetingWorkItem[] }, now: Date = new Date()): string[] {
  const w: string[] = [];
  const f = deriveFields(m.topics, m.follow_ups);
  if (m.attendees.length === 0) w.push('No attendees added.');
  if (f.topics.length === 0) w.push('No agenda items added.');
  const open = f.action_items.filter((a) => !a.done);
  if (open.some((a) => !a.owner?.trim())) w.push(`${open.filter((a) => !a.owner?.trim()).length} follow-up(s) have no owner.`);
  if (open.some((a) => !a.due_date && !a.due_text?.trim())) w.push(`${open.filter((a) => !a.due_date && !a.due_text?.trim()).length} follow-up(s) have no due date or timing note.`);
  if (m.work_items.some(workItemHasContent)) w.push(...workItemWarnings(m.work_items, m.attendees, now).filter((x) => x !== 'No attendees added.'));
  return w;
}

/* ------------------------------------------------------------------ */
/* Work Item minutes (the structure "From saved meeting" reads)        */
/* ------------------------------------------------------------------ */

interface WorkItemTextInput {
  title: string;
  meeting_date: string;
  attendees: string[];
  work_items: MeetingWorkItem[];
}

const RULE = '─'.repeat(40);

/** Anything typed in a work item at all (a completely empty one is dropped on save). */
export const workItemHasContent = (w: MeetingWorkItem): boolean =>
  [w.owner, w.project, w.requirement, w.discussion].some((s) => (s ?? '').trim()) || w.action_items.some((a) => (a.task ?? '').trim());

/** Task title for a work item. A blank Requirement falls back to something readable so it can still be pushed. */
export function workItemTitle(w: MeetingWorkItem): string {
  const req = (w.requirement ?? '').trim();
  if (req) return req;
  const act = w.action_items.find((a) => (a.task ?? '').trim())?.task.trim();
  if (act) return act.slice(0, 120);
  const talk = (w.discussion ?? '').split('\n').map((l) => l.replace(/^[-*•]\s*/, '').trim()).find(Boolean);
  return talk ? talk.slice(0, 120) : 'Untitled work item';
}

/** The whole meeting in one place: header, attendees, then every Work Item with its Action Items. */
export function workItemsToText(m: WorkItemTextInput): string {
  const L: string[] = ['MEETING', RULE, '', 'Title:', m.title.trim() || '(untitled)', '', 'Date:', m.meeting_date ? shortDate(m.meeting_date) : '(no date)'];
  if (m.attendees.length) L.push('', 'Attendees:', ...m.attendees);

  m.work_items
    .filter(workItemHasContent)
    .forEach((w, i) => {
      L.push('', '', `WORK ITEM ${i + 1}`, RULE, `Owner: ${w.owner.trim() || '(unassigned)'}`, `Project: ${w.project.trim() || '(not set)'}`, '', 'Requirement:', w.requirement.trim() || '(not set)');
      if (w.discussion.trim()) L.push('', 'Discussion:', w.discussion.trim());
      const actions = w.action_items.filter((a) => a.task.trim());
      if (actions.length) {
        L.push('', 'Action Items:');
        actions.forEach((a) => L.push(`- ${a.task.trim()}${a.due_date ? ` (due ${shortDate(a.due_date)})` : ''}`));
      }
      L.push('', 'Due Date:', w.due_date ? shortDate(w.due_date) : 'Not set');
    });
  return L.join('\n');
}

/** "Techmandu, Remit, Adxpress" / "Adxpress and Bringo" -> ['Techmandu','Remit','Adxpress']. A Work Item can only
 *  push to one Taskmandu project, so typing several business names into the one Project field — natural while
 *  taking live notes — needs splitting into one Work Item per business before it's pushed, or it silently creates
 *  a single new project with that whole string as its name. Used by the "Split into N Work Items" action. */
export function splitProjectNames(project: string): string[] {
  return project
    .split(/\s*(?:,|\/|&|(?:^|\s)and(?:\s|$))\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Non-blocking nudges for the Review step: what Brief to tickets will have to ask for later. */
export function workItemWarnings(items: MeetingWorkItem[], attendees: string[], now: Date = new Date()): string[] {
  const w: string[] = [];
  const today = localISO(now);
  const empty = items.filter((x) => workItemHasContent(x) && !x.requirement.trim()).length;
  if (empty) w.push(`${empty} Work Item${empty === 1 ? ' has' : 's have'} no Requirement — ${empty === 1 ? 'it' : 'they'} can still be saved and pushed, titled from the first Action Item or Discussion line.`);
  if (attendees.length === 0) w.push('No attendees added.');

  items
    .filter(workItemHasContent)
    .forEach((x, i) => {
      const n = `Work Item ${i + 1}`;
      const hasActions = x.action_items.some((a) => a.task.trim());
      if (!x.owner.trim()) w.push(`${n} has no owner — Taskmandu needs an assignee.`);
      if (!x.project.trim()) w.push(`${n} has no project${hasActions ? ', so its Action Items cannot become Subtasks' : ''}.`);
      else if (splitProjectNames(x.project).length > 1) w.push(`${n}'s project "${x.project.trim()}" looks like more than one business — a Work Item can only push to one Taskmandu project. Split this into one Work Item per business, or it will create a single new project with that whole name.`);
      if (!x.due_date) w.push(`${n} has no due date.`);
      else if (x.due_date < today) w.push(`${n} is due in the past — the date will be left blank in Brief to tickets.`);
      if (x.action_items.some((a) => a.task.trim() && a.due_date && a.due_date < today)) w.push(`${n} has Action Items due in the past — those dates will be left blank in Brief to tickets.`);
    });
  return w;
}
