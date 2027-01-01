import { getAssignedBy } from './assignedBy';
import type { CheckinData, CheckinSeen, CheckinTick } from '../types/pmCheckin';
import type { BudgetData, BudgetInput, CostRate, CostSettings, ProjectBudget } from './pmBudget';
import type { InvAction, InvAssignInput, InvByDeveloper, InvCoverage, InvFilters, InvFindingsInput, InvListResponse, InvOptions, InvestigationFull } from '../types/pmInvestigation';
import axios from 'axios';
import type {
  DraftTicket,
  BriefContext,
  PushTicket,
  PushResult,
  Report,
  ReportContent,
  ScopeItem,
  GitStatus,
  PullRequest,
  Employee,
  Contact,
  SendEmailInput,
  DigestPreview,
  TodayData,
  Project,
  ProjectInput,
  ProjectStatus,
  NewTaskInput,
  NewSubTaskInput,
  VariableInput,
  ProjectMember,
  MemberRole,
  MeetingMinutesSummary,
  CarryOver,
  TaskmanduActivityDraft,
  MeetingMinutesFull,
  MinutesDraft,
  MinutesInput,
  PmAllocation,
  PmMove,
  PmRoom,
  PmFit,
  PmFreePerson,
  PmIntake,
  PmIntakeInput,
  PmIntakeKind,
  PmBusiness,
  PmOperationGoal,
  PmOperationGoalInput,
  PmOperationPlan,
  PmOperationPlanInput,
  PmRoadmapItem,
  PmOperationTick,
  PmOperationDiscovery,
  PmOperationDiscoveryDraft,
  PmOperationDiscoveryDocument,
  AssistantReply,
  AssistantStatus,
  AssistantActionResult,
  WorkloadResponse,
  DictionaryData,
  DictionaryTerm,
  DictionaryChange,
  DictionaryPreview,
  ClassifyResult,
  CategoryReview,
  TaskCategory,
} from '../types/pm';
import { normalizeProject } from './normalizeProject';

// Assumes Laravel's default bootstrap.js already configured axios with
// withCredentials + X-CSRF-TOKEN (standard Breeze/Jetstream setup).
const api = axios.create({ baseURL: '/pm/api' });
// Every request says who tasks are assigned by (chosen in the task forms); the server falls back to the signed-in user.
api.interceptors.request.use((cfg) => { const by = getAssignedBy(); if (by) cfg.headers.set('X-Pm-Assigned-By', encodeURIComponent(by)); return cfg; });

/** Drop empty filter values so they are not sent as "". */
const cleanParams = (p?: object) => (p ? Object.fromEntries(Object.entries(p).filter(([, v]) => v !== '' && v !== undefined && v !== null)) : undefined);

// Normalise every project payload once, here, so components never see a
// missing array (see normalizeProject.ts).
api.interceptors.response.use((res) => {
  const d = res.data;
  if (d && typeof d === 'object') {
    if (d.project) d.project = normalizeProject(d.project);
    if (Array.isArray(d.projects)) d.projects = d.projects.map(normalizeProject);
  }
  return res;
});

type P = { project: Project };

export type ProposalStatus = 'draft' | 'submitted' | 'changes_requested' | 'approved' | 'rejected' | 'withdrawn';
export type ProposalRole = 'boss' | 'business_owner';
export type ProposalApproval = { state: 'pending' | 'approved' | 'changes_requested' | 'rejected'; at: string | null; by: string | null; comment: string | null };
export type ProposalReview = { id: number; version: number; actor_role: ProposalRole | 'pm'; actor_name: string | null; action: string; comment: string | null; created_at: string };
export type ProposalInput = {
  title: string; business_id: number | null; proposal_type: string; priority: string; audience: ProposalRole[]; prepared_by: string;
  summary: string; problem: string; proposed_solution: string; deliverables: string; expected_benefit: string; risks: string;
  budget_amount: string; estimated_hours: string; start_date: string; target_date: string; decision_due: string;
};
export type Proposal = {
  id: number; reference: string | null; business_id: number | null; business?: { id: number; name: string } | null; title: string; proposal_type: string; priority: string;
  status: ProposalStatus; audience: ProposalRole[]; prepared_by: string | null; summary: string | null; problem: string | null; proposed_solution: string | null;
  deliverables: string | null; expected_benefit: string | null; risks: string | null; budget_amount: string | null; estimated_hours: number | null;
  start_date: string | null; target_date: string | null; decision_due: string | null; version: number; submitted_at: string | null; decided_at: string | null;
  created_at: string; updated_at: string; reviews: ProposalReview[]; approvals: Partial<Record<ProposalRole, ProposalApproval>>;
};
export type ProposalAction = { action: 'submit' | 'withdraw' | 'reopen' | 'comment' | 'approve' | 'request_changes' | 'reject'; role?: ProposalRole; actor_name?: string; comment?: string };

export type SystemSpecificationItem = { title: string; description?: string; requirements?: string };
export type SystemSpecificationReference = { title?: string; url: string; notes?: string };
export type SystemSpecificationConversion = { id: number; goal_id: number; plan_id: number; created_at: string | null };
export type SystemSpecification = { id: number; business_id: number | null; business?: { id: number; name: string } | null; name: string; system_type: 'admin_dashboard' | 'website'; purpose: string | null; structure: SystemSpecificationItem[]; references: SystemSpecificationReference[]; ideas: string[]; discussion_notes: string | null; conversion?: SystemSpecificationConversion | null; updated_at: string };
export type SystemSpecificationInput = Omit<SystemSpecification, 'id' | 'business' | 'conversion' | 'updated_at'>;

export type RoadmapWeek = { weeks: { id: number; name: string; start: string }[]; starts: string[]; items: Record<string, { week: string | null; sent: boolean }> };

export type SavedPrompt = { id: number; key: 'goals' | null; title: string; body: string };

export const pmApi = {
  assistantChat: (messages: { role: 'user' | 'assistant'; content: string }[]) =>
    api.post<AssistantReply>('/assistant/chat', { messages }, { timeout: 150_000 }),
  assistantStatus: () => api.get<AssistantStatus>('/assistant/status'),
  assistantConfirm: (id: string) => api.post<AssistantActionResult>(`/assistant/actions/${id}/confirm`),
  assistantCancel: (id: string) => api.post<AssistantActionResult>(`/assistant/actions/${id}/cancel`),
  ask: (question: string) => api.post<{ answer: string }>('/ask', { question }),
  nudge: (cardId: number) => api.post<{ message: string }>(`/cards/${cardId}/nudge`),

  /** Record that a (template) nudge was actually sent, so Today can show "nudged 2d ago". */
  nudged: (cardId: number) => api.post<{ at: string }>(`/cards/${cardId}/nudged`),

  /** Current Today data without a page reload. */
  today: () => api.get<TodayData>('/today'),

  /** Team workload narrowed to a business (Taskmandu project) and/or a task category. */
  unestimated: () => api.get<{ tasks: { card_id: number; title: string; assignee: string | null; url: string | null; project_name: string | null; status: string | null; due_at: string | null }[] }>('/workload/unestimated'),
  workload: (filters: { project_id?: string; category?: string } = {}) => api.get<WorkloadResponse>('/workload', { params: filters }),

  /** Private keyword dictionary that sorts tasks into categories. */
  dictionary: () => api.get<DictionaryData>('/dictionary'),
  addDictionaryTerm: (label: string, term: string) => api.post<{ term: DictionaryTerm }>('/dictionary/terms', { label, term }),
  updateDictionaryTerm: (id: number, patch: { term?: string; enabled?: boolean }) => api.patch<{ term: DictionaryTerm }>(`/dictionary/terms/${id}`, patch),
  deleteDictionaryTerm: (id: number) => api.delete<{ ok: boolean }>(`/dictionary/terms/${id}`),
  previewDictionary: (changes: DictionaryChange[]) => api.post<DictionaryPreview>('/dictionary/preview', { changes }),
  testClassification: (title: string, description?: string) => api.post<ClassifyResult>('/dictionary/test', { title, description }),
  categoryReview: () => api.get<CategoryReview>('/dictionary/review'),
  setTaskCategory: (cardId: number, category: TaskCategory) => api.put<{ card_id: number; category: TaskCategory; override: TaskCategory | null }>(`/dictionary/cards/${cardId}/category`, { category }),
  resetTaskCategory: (cardId: number) => api.delete<{ card_id: number; category: TaskCategory; override: null }>(`/dictionary/cards/${cardId}/category`),

  /** Pull from Taskmandu now (can take a while), then return fresh Today data. */
  sync: () => api.post<TodayData & { synced: number }>('/sync', undefined, { timeout: 180_000 }),

  /** When Taskmandu data was last pulled (by anyone, including the background sync). */
  syncStatus: () => api.get<{ last_synced_at: string | null }>('/sync-status', { timeout: 10_000 }),

  /** The morning digest as text, plus which delivery channels are configured. */
  digest: () => api.get<DigestPreview>('/digest'),

  /** Send the morning digest now to the configured Slack / email channels. */
  sendDigest: () => api.post<{ sent: string[]; errors: Record<string, string> }>('/digest/send', undefined, { timeout: 60_000 }),

  snooze: (cardId: number) => api.post(`/cards/${cardId}/snooze`),

  verify: (cardId: number) => api.post(`/cards/${cardId}/verify`),

  /** Assign a sub-task from Today (updates Taskmandu, then the local copy). */
  assignSubtask: (id: number, employeeId: string) => api.post<{ id: number; assignee: string }>(`/subtasks/${id}/assign`, { employee_id: employeeId }),

  snoozeSubtask: (id: number) => api.post<{ id: number }>(`/subtasks/${id}/snooze`),

  draftBrief: (brief: string) =>
    api.post<{ tickets: DraftTicket[]; questions: string[]; truncated?: number }>('/brief', { brief }),

  employees: () => api.get<{ employees: Employee[] }>('/employees'),

  briefContext: () => api.get<BriefContext>('/brief/context'),

  recentPushes: () =>
    api.get<{ pushes: Array<{ id: number; title: string; task_id: string; project_id: string | null; project_name: string | null; occurred_at: string }> }>('/brief/pushes'),

  undoPush: (activityId: number) => api.post(`/brief/pushes/${activityId}/undo`),

  // ---- Cost rates and one budget per business (local PM records) ----
  budgets: () => api.get<BudgetData>('/budgets'),
  saveCostRates: (data: Pick<CostSettings, 'weekly_hours'> & { rates: Pick<CostRate, 'name' | 'employee_id' | 'monthly_cost'>[] }) => api.put<BudgetData>('/budgets/rates', data),
  createBudget: (data: BudgetInput & { project_id: string; project_name: string }) => api.post<{ budget: ProjectBudget }>('/budgets', data),
  updateBudget: (id: number, data: BudgetInput) => api.patch<{ budget: ProjectBudget }>('/budgets/' + id, data),
  approveBudget: (id: number, data: { approved_by: string; approved_on: string; approval_note: string | null }) => api.post<{ budget: ProjectBudget }>(`/budgets/${id}/approve`, data),
  deleteBudget: (id: number) => api.delete<{ deleted: boolean }>('/budgets/' + id),

  // ---- Weekly assignment plans (local PM records; approved tickets publish through the shared Taskmandu ticket publisher) ----
  // ---- Plan manager (private workspace; Send creates tasks in Taskmandu) ----
  teamCalendar: (from: string, to: string, fresh = false) => api.get<import('./pmPlan').TeamCal>('/team-calendar', { params: { from, to, ...(fresh ? { fresh: 1 } : {}) } }),
  capacity: (body: unknown) => api.post<import('./pmCapacity').Capacity>('/capacity', body),
  planExternal: () => api.get<{ cards: import('./pmPlan').ExtCard[] }>('/plan-manager/external'),
  planManager: () => api.get<import('./pmPlan').PlanResponse>('/plan-manager'),
  savePlanManager: (revision: number, doc: import('./pmPlan').Doc) => api.put<import('./pmPlan').PlanResponse>('/plan-manager', { revision, doc }),
  sendPlanManager: (task_ids: number[], update: boolean) =>
    api.post<import('./pmPlan').PlanResponse & { results: { task_id: number; ok: boolean; error: string | null; action?: string | null; status?: string | null }[] }>('/plan-manager/send', { task_ids, update }, { timeout: 240_000 }),
  deletePlanManagerTasks: (items: { tmid: string; project_id: string | null }[]) =>
    api.post<import('./pmPlan').PlanResponse & { results: { tmid: string; ok: boolean; error: string | null }[] }>('/plan-manager/delete-tasks', { items }, { timeout: 120_000 }),
  // The legacy /weekly-plans API is intentionally not exposed to the active frontend.

  projectHealth: () => api.get<{ health: any[] }>('/automation/health'),

  // Requests and ideas are local records; Taskmandu projects are their business identity.

  // Proposals prepared for the boss and business owners to review and approve.
  proposals: () => api.get<{ proposals: Proposal[] }>('/proposals'),
  createProposal: (data: ProposalInput) => api.post<{ proposal: Proposal }>('/proposals', data),
  updateProposal: (id: number, data: ProposalInput) => api.patch<{ proposal: Proposal }>(`/proposals/${id}`, data),
  deleteProposal: (id: number) => api.delete<{ deleted: boolean }>(`/proposals/${id}`),
  proposalAction: (id: number, data: ProposalAction) => api.post<{ proposal: Proposal }>(`/proposals/${id}/action`, data),

  // Independent system planning specifications (separate from legacy goals/plans).
  systemSpecifications: () => api.get<{ specifications: SystemSpecification[] }>('/system-specifications'),
  createSystemSpecification: (data: SystemSpecificationInput) => api.post<{ specification: SystemSpecification }>('/system-specifications', data),
  convertSystemSpecification: (id: number, data: { goal: Record<string, unknown>; plan: Record<string, unknown>; milestones: Record<string, unknown>[]; open_questions?: string[] }) => api.post<{ conversion: SystemSpecificationConversion; goal: { id: number; title: string }; plan: { id: number; title: string }; milestones_created: number }>(`/system-specifications/${id}/convert`, data),
  updateSystemSpecification: (id: number, data: SystemSpecificationInput) => api.patch<{ specification: SystemSpecification }>(`/system-specifications/${id}`, data),
  deleteSystemSpecification: (id: number) => api.delete<{ deleted: boolean }>(`/system-specifications/${id}`),

  // Boss & business operations workspace records are local to this PM app.
  businesses: () => api.get<{ businesses: PmBusiness[] }>('/businesses'),
  createBusiness: (data: { name: string; description?: string | null; status?: 'active' | 'paused' }) => api.post<{ business: PmBusiness }>('/businesses', data),
  updateBusiness: (id: number, data: { name?: string; description?: string | null; status?: 'active' | 'paused' }) => api.patch<{ business: PmBusiness }>(`/businesses/${id}`, data),
  deleteBusiness: (id: number) => api.delete<{ deleted: true }>(`/businesses/${id}`),
  prompts: () => api.get<{ prompts: SavedPrompt[] }>('/operation/prompts'),
  createPrompt: (data: { key?: 'goals'; title: string; body: string }) => api.post<{ prompt: SavedPrompt }>('/operation/prompts', data),
  updatePrompt: (id: number, data: { title: string; body: string }) => api.patch<{ prompt: SavedPrompt }>(`/operation/prompts/${id}`, data),
  deletePrompt: (id: number) => api.delete<{ deleted: true }>(`/operation/prompts/${id}`),
  operationGoals: (params: Record<string, string> = {}) => api.get<{ goals: PmOperationGoal[] }>('/operation/goals', { params }),
  createOperationGoal: (data: PmOperationGoalInput) => api.post<{ goal: PmOperationGoal }>('/operation/goals', data),
  updateOperationGoal: (id: number, data: Partial<PmOperationGoalInput>) => api.patch<{ goal: PmOperationGoal }>(`/operation/goals/${id}`, data),
  deleteOperationGoal: (id: number) => api.delete<{ deleted: true }>(`/operation/goals/${id}`),
  reorderOperationGoals: (ids: number[]) => api.post<{ ok: true }>('/operation/goals/reorder', { ids }),
  checkin: () => api.get<CheckinData>('/checkin'),
  checkinTick: (body: { source: string; source_id: string; discussed?: boolean; fixed?: boolean; note?: string | null; confirm?: boolean }) =>
    api.patch<{ key: string; tick: CheckinTick | null }>('/checkin/ticks', body),
  checkinSeen: (body: { view: 'team' | 'project'; name: string; weight: number; items: CheckinSeen['items'] }) => api.post<{ key: string; seen: CheckinSeen }>('/checkin/seen', body),
  checkinReset: (keys: string[]) => api.post<{ cleared: number }>('/checkin/reset', { keys }),
  operationDiscovery: (id: number) => api.get<{ discovery: PmOperationDiscovery }>(`/operation/plans/${id}/discovery`),
  updateOperationDiscovery: (id: number, data: Partial<Pick<PmOperationDiscovery, 'owner_name'|'owner_email'|'answers'|'research_notes'|'pasted_report'>>) =>
    api.patch<{ discovery: PmOperationDiscovery }>(`/operation/plans/${id}/discovery`, data),
  createOperationDiscoveryLink: (id: number) =>
    api.post<{ url: string; expires_at: string }>(`/operation/plans/${id}/discovery/share-link`),
  uploadOperationDiscoveryDocument: (id: number, file: File) => {
    const body = new FormData(); body.append('file', file);
    return api.post<{ discovery: PmOperationDiscovery }>(`/operation/plans/${id}/discovery/documents`, body);
  },
  generateOperationAiDraft: (id: number) =>
    api.post<{ draft: PmOperationDiscoveryDraft; generated_at: string; provider: string|null; model: string|null }>(`/operation/plans/${id}/generate-ai-draft`),
  applyOperationAiDraft: (id: number) =>
    api.post<{ applied: boolean }>(`/operation/plans/${id}/apply-ai-draft`),
  restoreOperationPlanRevision: (planId: number, revisionId: number) =>
    api.post<{ restored: boolean }>(`/operation/plans/${planId}/revisions/${revisionId}/restore`),
  publicOperationDiscovery: (token: string) =>
    api.get<{ plan_title: string; business_name: string|null; owner_name: string|null; owner_email: string|null; answers: Record<string,string>; follow_up_questions: string[]; research_notes: string|null; pasted_report: string|null; documents: PmOperationDiscoveryDocument[]; submitted_at: string|null }>(`/public/discovery/${token}`),
  uploadPublicOperationDiscoveryDocument: (token: string, file: File) => {
    const body = new FormData(); body.append('file', file);
    return api.post<{ document: PmOperationDiscoveryDocument }>(`/public/discovery/${token}/documents`, body);
  },
  savePublicOperationDiscovery: (token: string, data: { owner_name: string; owner_email?: string|null; answers: Record<string,string>; research_notes?: string|null; pasted_report?: string|null; submit?: boolean }) =>
    api.put<{ saved: boolean; submitted_at: string|null }>(`/public/discovery/${token}`, data),

  operationPlans: (params: Record<string, string> = {}) => api.get<{ plans: PmOperationPlan[] }>('/operation/plans', { params }),
  createOperationPlan: (data: PmOperationPlanInput) => api.post<{ plan: PmOperationPlan }>('/operation/plans', data),
  updateOperationPlan: (id: number, data: Partial<PmOperationPlanInput>) => api.patch<{ plan: PmOperationPlan }>(`/operation/plans/${id}`, data),
  linkOperationPlanPhaseTask: (planId: number, phaseIndex: number, data: { task_id: string; card_id: number }) =>
    api.post<{ plan: PmOperationPlan }>(`/operation/plans/${planId}/phases/${phaseIndex}/tasks`, data),
  transitionOperationPlan: (id: number, data: { status: string; boss_feedback?: string; approval_notes?: string }) => api.post<{ plan: PmOperationPlan }>(`/operation/plans/${id}/transition`, data),
  tickOperationPlan: (id: number, data: PmOperationTick) => api.patch<{ plan: PmOperationPlan }>(`/operation/plans/${id}/tick`, data),
  duplicateOperationPlan: (id: number) => api.post<{ plan: PmOperationPlan }>(`/operation/plans/${id}/duplicate`),
  deleteOperationPlan: (id: number) => api.delete<{ deleted: true }>(`/operation/plans/${id}`),
  archivedOperations: (params: { q?: string; page?: number }) => api.get<{ plans: PmOperationPlan[]; goals: PmOperationGoal[]; total: number; more: boolean }>('/operation/archived', { params }),
  archiveCompletedOperations: () => api.post<{ plans: number; goals: number }>('/operation/archive-completed'),
  archiveOperation: (kind: 'plans' | 'goals', id: number) => api.post<{ ok: true }>(`/operation/${kind}/${id}/archive`),
  restoreOperation: (kind: 'plans' | 'goals', id: number) => api.post<{ ok: true }>(`/operation/${kind}/${id}/restore`),
  reorderOperationPlans: (ids: number[]) => api.post<{ ok: true }>('/operation/plans/reorder', { ids }),
  createRoadmapItem: (planId: number, data: Partial<PmRoadmapItem> & { title: string }) => api.post<{ item: PmRoadmapItem }>(`/operation/plans/${planId}/roadmap-items`, data),
  updateRoadmapItem: (planId: number, itemId: number, data: Partial<PmRoadmapItem>) => api.patch<{ item: PmRoadmapItem }>(`/operation/plans/${planId}/roadmap-items/${itemId}`, data),
  reorderRoadmapItems: (planId: number, ids: number[]) => api.post<{ ok: true }>(`/operation/plans/${planId}/roadmap-items/reorder`, { ids }),
  roadmapWeek: () => api.get<RoadmapWeek>('/operation/roadmap-week'),
  addToRoadmapWeek: (data: { week_id: number | null; new_week_start: string | null; items: { id: number; who: string; project_id: string | null; project_name: string | null; priority: string }[] }) =>
    api.post<RoadmapWeek & { added: number; skipped: string[] }>('/operation/roadmap-week', data),
  deleteRoadmapItem: (planId: number, itemId: number) => api.delete<{ deleted: true }>(`/operation/plans/${planId}/roadmap-items/${itemId}`),


  intakes: (kind?: PmIntakeKind) =>
    api.get<{ intakes: PmIntake[] }>('/intakes', { params: kind ? { kind } : undefined }),

  createIntake: (data: PmIntakeInput) =>
    api.post<{ intake: PmIntake }>('/intakes', data),

  updateIntake: (id: number, data: Partial<PmIntakeInput> & { status?: PmIntake['status']; clarification?: string | null; decision_notes?: string | null; confirm_taskmandu?: boolean }) =>
    api.patch<{ intake: PmIntake }>(`/intakes/${id}`, data),

  intakeFree: (body: { week: string; intake_id?: number | null; staged_moves?: PmMove[] }) =>
    api.post<{ week: string; people: PmFreePerson[] }>('/intake-free', body),

  intakeRoom: (id: number, body: { week: string; person_id: string; staged_moves?: PmMove[] }) =>
    api.post<PmRoom>(`/intakes/${id}/room`, body),

  fitIntake: (id: number, body: { estimate_hours?: number | null; allocations?: PmAllocation[]; staged_moves?: PmMove[] }) =>
    api.post<{ fit: PmFit }>(`/intakes/${id}/fit`, body),

  deleteIntake: (id: number) => api.delete<{ deleted: true }>(`/intakes/${id}`),

  /** Push Tasks into Taskmandu and optionally link them back to their source request. */
  pushTickets: (tickets: PushTicket[], projectId?: string, intakeId?: number) =>
    api.post<{ results: PushResult[]; created: number; newly_created: number; updated: number; failed: number; intake_status?: PmIntake['status'] | null; intake_task_links?: PmIntake['task_links'] | null }>('/brief/push', {
      tickets,
      project_id: projectId || null,
      intake_id: intakeId || null,
    }),

  reportOverview: () => api.get<any>('/reports/overview'),

  reportPeriod: (from: string, to: string) => api.get<any>('/reports/period', { params: { from, to } }),

  reports: () => api.get<{ reports: Report[] }>('/reports'),

  /** date = YYYY-MM-DD (defaults to today server-side); notes = custom text to split into the template. */
  generateReportPack: (payload: { period_type: 'daily' | 'weekly' | 'date_range'; date?: string; from?: string; to?: string; sync?: boolean }) =>
    api.post<{ reports: Report[]; warning: string | null }>('/reports/pack', payload),

  generateReport: (date: string, notes: string, sync: boolean, kind: 'daily' | 'weekly' = 'daily') =>
    api.post<{ report: Report; warning: string | null }>('/reports', { date, notes: notes || null, sync, kind }),

  deleteReport: (id: number) => api.delete(`/reports/${id}`),

  updateReport: (id: number, content: ReportContent, notes?: string | null, body?: string) => api.patch<{ report: Report }>(`/reports/${id}`, { content, notes, body }),

  scopeCheck: (brief: string, message: string) =>
    api.post<{ items: ScopeItem[] }>('/scope', { brief, message }),

  scopeEmail: (items: ScopeItem[], clientName?: string, rate?: string) =>
    api.post<{ email: string }>('/scope/email', { items, client_name: clientName, rate }),

  gitStatus: () => api.get<{ git: GitStatus; pull_requests: PullRequest[] }>('/git/status'),

  gitFetch: () => api.post<{ git: GitStatus }>('/git/fetch'),

  gitPull: () => api.post<{ git: GitStatus }>('/git/pull'),

  gitPush: () => api.post<{ git: GitStatus }>('/git/push'),

  gitCheckout: (branch: string) => api.post<{ git: GitStatus }>('/git/checkout', { branch }),

  // ---- Projects (live passthrough to Taskmandu) -------------------------
  // Every mutating call returns the whole updated project: {project}.

  projects: (params?: { search?: string; status?: ProjectStatus }) =>
    api.get<{ projects: Project[] }>('/projects', { params }),

  project: (id: string) => api.get<P>(`/projects/${id}`),

  createProject: (data: ProjectInput) => api.post<P>('/projects', data),

  updateProject: (id: string, data: Partial<ProjectInput>) => api.patch<P>(`/projects/${id}`, data),

  deleteProject: (id: string) => api.delete<{ deleted: true }>(`/projects/${id}`),

  // Documents (multipart upload, max 5 MB)
  addDocument: (projectId: string, data: { file: File; name?: string; description?: string }) => {
    const form = new FormData();
    form.append('file', data.file);
    if (data.name) form.append('name', data.name);
    if (data.description) form.append('description', data.description);
    return api.post<P>(`/projects/${projectId}/documents`, form);
  },

  updateDocument: (projectId: string, docId: string, data: { name?: string; description?: string }) =>
    api.patch<P>(`/projects/${projectId}/documents/${docId}`, data),

  deleteDocument: (projectId: string, docId: string) =>
    api.delete<P>(`/projects/${projectId}/documents/${docId}`),

  // Shared variables ("secrets")
  addVariable: (projectId: string, data: VariableInput) =>
    api.post<P>(`/projects/${projectId}/variables`, data),

  updateVariable: (projectId: string, varId: string, data: Partial<VariableInput>) =>
    api.patch<P>(`/projects/${projectId}/variables/${varId}`, data),

  deleteVariable: (projectId: string, varId: string) =>
    api.delete<P>(`/projects/${projectId}/variables/${varId}`),

  // Media → Cloudflare R2; returns the {name,size,url} pointer to attach to a task / sub-task.
  uploadMedia: (file: File) => {
    const f = new FormData();
    f.append('file', file);
    return api.post<{ name: string; size: string; url: string; mime: string }>('/media', f);
  },
  mediaStatus: () => api.get<{ configured: boolean; max_mb: number }>('/media/status'),

  // Tasks + comments
  addProjectTask: (projectId: string, data: NewTaskInput) =>
    api.post<P>(`/projects/${projectId}/tasks`, data),

  updateProjectTask: (projectId: string, taskId: string, data: Partial<NewTaskInput>) =>
    api.patch<P>(`/projects/${projectId}/tasks/${taskId}`, data),

  deleteProjectTask: (projectId: string, taskId: string) =>
    api.delete<P>(`/projects/${projectId}/tasks/${taskId}`),

  addTaskComment: (projectId: string, taskId: string, text: string) =>
    api.post<P>(`/projects/${projectId}/tasks/${taskId}/comments`, { text }),

  // Sub-tasks + comments
  addSubTask: (projectId: string, taskId: string, data: NewSubTaskInput) =>
    api.post<P>(`/projects/${projectId}/tasks/${taskId}/subtasks`, data),

  updateSubTask: (projectId: string, taskId: string, subTaskId: string, data: Partial<NewSubTaskInput>) =>
    api.patch<P>(`/projects/${projectId}/tasks/${taskId}/subtasks/${subTaskId}`, data),

  deleteSubTask: (projectId: string, taskId: string, subTaskId: string) =>
    api.delete<P>(`/projects/${projectId}/tasks/${taskId}/subtasks/${subTaskId}`),

  addSubTaskComment: (projectId: string, taskId: string, subTaskId: string, text: string) =>
    api.post<P>(`/projects/${projectId}/tasks/${taskId}/subtasks/${subTaskId}/comments`, { text }),

  // Members
  projectMembers: (projectId: string) =>
    api.get<{ members: ProjectMember[] }>(`/projects/${projectId}/members`),

  addProjectMember: (projectId: string, data: { userId: string; role?: MemberRole; name?: string }) =>
    api.post<P>(`/projects/${projectId}/members`, data),

  removeProjectMember: (projectId: string, memberId: string) =>
    api.delete<P>(`/projects/${projectId}/members/${memberId}`),

  // ---- Email (Brevo SMTP) ----------------------------------------------
  contacts: () => api.get<{ contacts: Contact[] }>('/contacts'),

  saveContacts: (contacts: { name: string; email: string }[]) => api.put<{ saved: number }>('/contacts', { contacts }),

  sendEmail: (data: SendEmailInput) => api.post<{ sent: number; at: string }>('/email', data),

  // ---- Meeting minutes (plain local CRUD, no Taskmandu) -----------------

  minutesList: () => api.get<{ minutes: MeetingMinutesSummary[] }>('/minutes'),

  minutesShow: (id: number) => api.get<{ minute: MeetingMinutesFull }>(`/minutes/${id}`),

  /** Reshapes pasted rough notes into the standard fields — nothing is saved. */
  minutesDraft: (notes: string) => api.post<{ draft: MinutesDraft }>('/minutes/draft', { notes }),

  minutesCreate: (data: MinutesInput) => api.post<{ minute: MeetingMinutesFull }>('/minutes', data),

  minutesUpdate: (id: number, data: Partial<MinutesInput>) =>
    api.patch<{ minute: MeetingMinutesFull }>(`/minutes/${id}`, data),

  minutesDelete: (id: number) => api.delete<{ deleted: true }>(`/minutes/${id}`),
  minutesActivityDraft: (from: string, to: string) => api.post<TaskmanduActivityDraft>('/minutes/activity-draft', { from, to }),

  /** Unfinished Work Items from the last meeting plus overdue / blocked / stuck board tasks. */
  minutesCarryOver: () => api.get<CarryOver>('/minutes/carry-over'),

  // ---- Team Workload → Investigation (local only; never writes to Taskmandu) ----
  invList: (params?: InvFilters) => api.get<InvListResponse>('/investigations', { params: cleanParams(params) }),
  invOptions: () => api.get<InvOptions>('/investigations/options'),
  invCoverage: () => api.get<InvCoverage>('/investigations/coverage'),
  invByDeveloper: () => api.get<{ developers: InvByDeveloper[] }>('/investigations/by-developer'),
  invShow: (id: number) => api.get<{ investigation: InvestigationFull }>(`/investigations/${id}`),
  invCreate: (data: InvAssignInput) => api.post<{ investigation: InvestigationFull }>('/investigations', data),
  invUpdate: (id: number, data: Partial<InvAssignInput>) => api.patch<{ investigation: InvestigationFull }>(`/investigations/${id}`, data),
  invReassign: (id: number, data: { developer_name: string; developer_employee_id?: string | null; note?: string }) =>
    api.post<{ investigation: InvestigationFull }>(`/investigations/${id}/reassign`, data),
  invFindings: (id: number, data: InvFindingsInput) => api.patch<{ investigation: InvestigationFull }>(`/investigations/${id}/findings`, data),
  invReview: (id: number, data: { review_comments?: string | null; followups?: { uid: string; convert?: boolean; reference?: string }[] }) =>
    api.patch<{ investigation: InvestigationFull }>(`/investigations/${id}/review`, data),
  invTransition: (id: number, action: InvAction, comments?: string) =>
    api.post<{ investigation: InvestigationFull }>(`/investigations/${id}/transition`, { action, comments }),
};
