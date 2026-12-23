import type { PmPage } from '@/lib/pmNav';

/**
 * The daily routine shown on the Daily Checklist. Edit the text here; the server stores whatever item ids it is
 * sent, so adding or renaming items needs no PHP change.
 *  - ids starting "plan_" belong to the running strategy plan: they stay ticked from one day to the next.
 *  - "optional" items only apply when the thing happens, so they never block a step from being done.
 */
export interface RoutineItem {
  id: string;
  text: string;
  go?: PmPage;
  optional?: boolean;
  notes?: string[];
  /** Which live number to show beside the item. */
  hint?: 'sync' | 'tasks' | 'qa';
}
export interface RoutineGroup { title?: string; items: RoutineItem[] }
export type Section = 'Start' | 'Focus' | 'Check and assign' | 'Close';
export interface RoutineStep {
  n: number;
  section: Section;
  title: string;
  /** Sydney evening time, e.g. "5:50". */
  time: string;
  minutes: number | null;
  note?: string;
  groups: RoutineGroup[];
  /** Strategy stages: worked through one at a time over several days. */
  stages?: { key: string; title: string; items: RoutineItem[] }[];
}
export type Mode = 'full' | 'short' | 'weekend';

export const MODES: { key: Mode; label: string; steps: number[] | null }[] = [
  { key: 'full', label: 'Full day', steps: null },
  { key: 'short', label: 'Short day', steps: [1, 2, 4, 12] },
  { key: 'weekend', label: 'Weekend work', steps: [1, 4, 6, 12] },
];

/** 0 = Sunday … 6 = Saturday, for a "YYYY-MM-DD" date. */
export const weekdayOf = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

/**
 * From 4 April 2027, whenever Sydney is off daylight saving, the Nepal team leaves at 10:15pm instead of 11:15pm,
 * so the closing steps move forward. It switches back by itself when daylight saving restarts.
 */
export function teamLeavesEarly(day: string): boolean {
  if (day < '2027-04-04') return false;
  const hourAtUtcMidnight = new Intl.DateTimeFormat('en-GB', { timeZone: 'Australia/Sydney', hour: '2-digit', hourCycle: 'h23' })
    .format(new Date(`${day}T00:00:00Z`));
  return Number(hourAtUtcMidnight) === 10; // UTC+10 = standard time
}

export function defaultMode(day: string): Mode {
  const d = weekdayOf(day);
  return d === 0 || d === 6 ? 'weekend' : 'full';
}

export function modeOf(ticks: Record<string, boolean>, day: string): Mode {
  return MODES.find((m) => ticks[`mode_${m.key}`])?.key ?? defaultMode(day);
}

const SITES: Record<number, string> = { 1: 'Techmandu', 2: 'ADXPS', 3: 'AD Events', 4: 'AD Tax', 5: 'AD Remit' };

const WEEKLY: Record<number, { title: string; items: RoutineItem[] }> = {
  1: {
    title: 'Monday: plan the week',
    items: [
      { id: 's5_mon_capacity', text: 'Team workload → Capacity: who’s full, who’s free', go: 'team' },
      { id: 's5_mon_plan', text: 'Plan manager → Week → + New plan → add tasks, hours → Approve plan', go: 'plan-manager' },
      { id: 's5_mon_queue', text: '2–3 tasks queued per person in Taskmandu (short? ask Claude for Supabase warnings)', go: 'team' },
    ],
  },
  2: {
    title: 'Tuesday: investigations',
    items: [
      { id: 's5_tue_assign', text: 'Team workload → Investigations → + Assign investigation (project, developer, due date, scope)', go: 'team' },
      { id: 's5_tue_convert', text: 'Finished ones → Copy selected as task list → Brief to tickets', go: 'brief' },
    ],
  },
  3: {
    title: 'Wednesday: SEO report',
    items: [
      { id: 's5_wed_report', text: 'Paste it into Claude with page links and check what’s implemented' },
      { id: 's5_wed_gaps', text: 'Each gap → QA Center → Add QA item', go: 'qa' },
    ],
  },
  5: {
    title: 'Friday: close the week',
    items: [
      { id: 's5_fri_close', text: 'Plan manager → Close week → check carry-over', go: 'plan-manager' },
      { id: 's5_fri_decide', text: 'Operations: decide waiting requests and ideas', go: 'operations' },
      { id: 's5_fri_risk', text: 'Projects & tasks: sort by risk, check the worst', go: 'projects' },
    ],
  },
};

const STAGES: NonNullable<RoutineStep['stages']> = [
  { key: 'a', title: 'A. Goal', items: [
    { id: 'plan_a_new', text: 'Operations & Requests → Goals & Dates → + New goal / date', go: 'operations' },
    { id: 'plan_a_define', text: 'Goal, business, deadline, how you’ll measure it' },
  ] },
  { key: 'b', title: 'B. Research', items: [
    { id: 'plan_b_research', text: 'Ask Claude: competitors, pricing, user needs, tech options, cost' },
    { id: 'plan_b_pick', text: 'Pick one direction' },
  ] },
  { key: 'c', title: 'C. Requirements', items: [
    { id: 'plan_c_questions', text: 'Claude drafts the questions: users, problem, must-haves, budget, approver' },
    { id: 'plan_c_answers', text: 'Get the answers' },
  ] },
  { key: 'd', title: 'D. Plan', items: [
    { id: 'plan_d_create', text: 'Operations → Plans → + Create plan: scope, milestones, proposed tasks', go: 'operations' },
    { id: 'plan_d_approve', text: 'Submit for boss review → Record approval' },
  ] },
  { key: 'e', title: 'E. Tasks', items: [
    { id: 'plan_e_parse', text: 'Copy tasks to Brief workflow → paste → Parse meeting notes', go: 'brief' },
    { id: 'plan_e_push', text: 'Check owners and dates → Push to Taskmandu' },
  ] },
];

/** Today's steps, in the order to do them. */
export function buildRoutine(day: string, mode: Mode): RoutineStep[] {
  const weekday = weekdayOf(day);
  const weekly = WEEKLY[weekday];
  const site = SITES[weekday];
  const early = teamLeavesEarly(day);

  const steps: RoutineStep[] = [
    { n: 1, section: 'Start', title: 'Get ready', time: '5:50', minutes: 10, groups: [{ items: [
      { id: 's1_sync', text: 'PM dashboard → Sync now → wait for green', go: 'today', hint: 'sync' },
      { id: 's1_needs', text: 'Today → “Needs you today”: red rows first', go: 'today', hint: 'tasks' },
      { id: 's1_review', text: 'My Action List → Daily review: answer the six questions', go: 'action-list' },
      { id: 's1_actions', text: 'Meetings & follow-ups → Open actions: note overdue ones', go: 'minutes' },
      { id: 's1_agenda', text: 'Check-in → By team → each person → Make talking agenda', go: 'checkin' },
    ] }] },
    { n: 2, section: 'Start', title: 'Devops meeting', time: '6:00', minutes: 15, groups: [
      { title: 'Ask each person', items: [
        { id: 's2_done', text: 'What got done?' },
        { id: 's2_today', text: 'What’s today’s task and due date?' },
        { id: 's2_blocking', text: 'What’s blocking you?' },
      ] },
      { items: [
        { id: 's2_qafails', text: 'Cover QA fails to fix today', go: 'qa' },
        { id: 's2_checkin', text: 'In Check-in: tick Discussed, record agreements with + Note, then Mark as checked', go: 'checkin' },
      ] },
    ] },
    { n: 3, section: 'Start', title: 'Messages', time: '6:15', minutes: 15, groups: [{ items: [
      { id: 's3_hyperce', text: 'Ask Hyperce: what’s done, blocked, ready for QA?' },
      { id: 's3_whatsapp', text: 'Sort each WhatsApp message', notes: [
        'Decision needed → reply “Decision / Owner / By when”',
        'Work for later → Action List → “Write anything down” → Save to Inbox',
        'Client request → Operations & Requests → + Capture work',
      ] },
    ] }] },
    { n: 4, section: 'Start', title: 'QA Center', time: '6:30', minutes: 30, groups: [{ items: [
      { id: 's4_queue', text: 'Queue tab, priority business first', go: 'qa', hint: 'qa' },
      { id: 's4_read', text: 'Open item → read description, comments, screenshots' },
      { id: 's4_test', text: 'Start testing → test and tick each subtask' },
      { id: 's4_code', text: 'Unsure about code? Send Claude the task and repo', optional: true },
      { id: 's4_pass', text: 'Works → Pass (all subtasks ticked)', optional: true },
      { id: 's4_fail', text: 'Broken → Failure note + screenshot → Fail and send back', optional: true },
      { id: 's4_stuck', text: '“Pending review is stuck” → recreate the task in Taskmandu, delete the old one', optional: true },
      { id: 's4_send', text: 'Press Send verdicts to Taskmandu (not “Back to queue (all decided)”)' },
    ] }] },
    { n: 5, section: 'Focus', title: weekly ? `Weekly job. ${weekly.title}` : 'Weekly job', time: '7:00', minutes: 30,
      note: weekly ? undefined : 'No weekly job today. Start strategy at 7:00.',
      groups: weekly ? [{ items: weekly.items }] : [] },
    { n: 6, section: 'Focus', title: 'Strategy, until 9:00', time: weekly ? '7:30' : '7:00', minutes: null,
      note: 'One plan at a time. Do the first unfinished stage.',
      groups: [{ items: [{ id: 's6_worked', text: 'Worked on the current stage today' }] }], stages: STAGES },
    { n: 7, section: 'Check and assign', title: 'Design and print QA', time: '9:00', minutes: 20, groups: [{ items: [
      { id: 's7_brand', text: 'Correct logo and colours' },
      { id: 's7_text', text: 'Spelling, prices, dates, contact details' },
      { id: 's7_print', text: 'Print: size, bleed, margins, CMYK, 300 dpi', optional: true },
      { id: 's7_reply', text: 'Send designer “approved” or numbered changes with a due date' },
    ] }] },
    { n: 8, section: 'Check and assign', title: site ? `Website QA: ${site}` : 'Website QA', time: '9:20', minutes: 20,
      note: 'Monday Techmandu, Tuesday ADXPS, Wednesday AD Events, Thursday AD Tax, Friday AD Remit.',
      groups: [{ items: [
        { id: 's8_devices', text: 'Check on phone and desktop' },
        { id: 's8_links', text: 'Pages, images and links work' },
        { id: 's8_form', text: 'Submit a form marked “TEST”; confirm it arrives' },
        { id: 's8_problem', text: 'Problem → Add QA item with screenshot', go: 'qa', optional: true },
      ] }] },
    { n: 9, section: 'Check and assign', title: 'ADXPS dashboard', time: '9:40', minutes: 10, groups: [{ items: [
      { id: 's9_new', text: 'New enquiries, orders, bookings' },
      { id: 's9_failures', text: 'Failures or unanswered items → Action List', go: 'action-list', optional: true },
    ] }] },
    { n: 10, section: 'Check and assign', title: 'Make tasks', time: '9:50', minutes: 25, groups: [{ items: [
      { id: 's10_send', text: 'Each new note → Send to… → Taskmandu task (project, owner, due date)', go: 'action-list' },
      { id: 's10_clear', text: 'Each task says what, done when, and has a link or screenshot' },
      { id: 's10_chased', text: 'Chased someone → Followed up + next date', optional: true },
    ] }] },
    { n: 11, section: 'Close', title: 'Retest', time: '10:15', minutes: 15, groups: [{ items: [
      { id: 's11_retest', text: 'QA Center: retest today’s fixes', go: 'qa', hint: 'qa' },
    ] }] },
    { n: 12, section: 'Close', title: 'Tomorrow’s work', time: '10:30', minutes: 10,
      note: `Team leaves ${early ? '10:15' : '11:15'} pm.`,
      groups: [{ items: [
        { id: 's12_devops', text: 'Each devops member has a next task', go: 'team' },
        { id: 's12_hyperce', text: 'Hyperce has a next task' },
        { id: 's12_send', text: 'Send each: “Tomorrow: … Done when: …”' },
      ] }] },
    { n: 13, section: 'Close', title: 'Boss update', time: '10:40', minutes: 10, groups: [{ items: [
      { id: 's13_open', text: 'Reports → Daily & weekly reports → Daily (Fri: Weekly)', go: 'reports' },
      { id: 's13_generate', text: 'Tick Sync Taskmandu first → Generate report pack' },
      { id: 's13_edit', text: 'Edit report inline: blockers, strategy progress, what you need' },
      { id: 's13_export', text: 'Export DOCX → send' },
    ] }] },
    { n: 14, section: 'Close', title: 'Shut down', time: '10:50', minutes: 10, groups: [{ items: [
      { id: 's14_statuses', text: 'Update changed task statuses', go: 'projects' },
      { id: 's14_top3', text: 'Save tomorrow’s top 3 in Action List, due tomorrow', go: 'action-list' },
    ] }] },
  ];

  let ordered = steps;
  if (early) {
    // Steps 11–13 at 9:00, then 7–10.
    const at: Record<number, string> = { 11: '9:00', 12: '9:15', 13: '9:25', 7: '9:35', 8: '9:55', 9: '10:15', 10: '10:25' };
    ordered = [1, 2, 3, 4, 5, 6, 11, 12, 13, 7, 8, 9, 10, 14].map((n) => {
      const step = steps[n - 1];
      return at[n] ? { ...step, time: at[n] } : step;
    });
  }

  const only = MODES.find((m) => m.key === mode)?.steps;
  return only ? ordered.filter((s) => only.includes(s.n)) : ordered;
}

/** Items that must be ticked for the step to count as done today. */
export const requiredItems = (step: RoutineStep) => step.groups.flatMap((g) => g.items).filter((i) => !i.optional);

export const requiredIds = (steps: RoutineStep[]) => steps.flatMap((s) => requiredItems(s).map((i) => i.id));
