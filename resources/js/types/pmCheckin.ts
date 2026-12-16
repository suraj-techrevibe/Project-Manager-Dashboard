export type CheckinReason = { code: string; label: string; weight: number };
export type CheckinSummary = { code: string; label: string; count: number };
export type CheckinSource = 'task' | 'subtask' | 'action' | 'meeting' | 'investigation' | 'qa_review' | 'qa_issue' | 'request';

export type CheckinItem = {
  key: string;
  source: CheckinSource;
  source_id: string;
  title: string;
  person: string | null;
  people: string[];
  project: string | null;
  due: string | null;
  since: string | null;
  reasons: CheckinReason[];
  weight: number;
  status: 'risky' | 'in_progress' | 'qa' | 'waiting' | 'other';
  nudged_at: string | null;
  followed_up_at: string | null;
  url: string | null;
  detail: string | null;
  /** Taskmandu project + task ids, when the item is a Taskmandu task or sub-task (opens the editable detail). */
  task_ref: { project_id: string; task_id: string } | null;
};

export type CheckinInvolved = { name: string; total: number; risky: number };

type Groups = { risky: CheckinItem[]; qa: CheckinItem[]; in_progress: CheckinItem[]; waiting: CheckinItem[]; other: CheckinItem[]; other_count: number };

export type CheckinPerson = Groups & {
  name: string;
  level: 'High' | 'Medium' | 'Low';
  weight: number;
  reasons: CheckinSummary[];
  snapshot: { open: number; in_qa: number; overdue: number; blocked: number; due_soon: number; no_estimate: number; week_hours: number; capacity: number; over_hours: number; leave_days: number };
  over_capacity: { hours: number; weight: number } | null;
  involved: CheckinInvolved[];
};

export type CheckinProject = Groups & {
  name: string;
  level: 'High' | 'Medium' | 'Low';
  weight: number;
  reasons: CheckinSummary[];
  snapshot: { open: number; done: number; total: number; overdue: number; blocked: number; due_soon: number; unassigned: number };
  involved: CheckinInvolved[];
};

export type CheckinTick = { discussed_at: string | null; fixed_at: string | null; note: string | null; note_at?: string | null };
export type CheckinSeen = { weight: number; at: string | null; items: Record<string, { r: string[]; s: string }> };

export type CheckinData = {
  team: CheckinPerson[];
  projects: CheckinProject[];
  unlinked: { count: number; items: (CheckinItem & { person_raw: string | null; project_raw: string | null })[] };
  ticks: Record<string, CheckinTick>;
  seen: Record<string, CheckinSeen>;
  generated_at: string;
};
