import { useEffect, useRef, useState } from 'react';
import PopupForm from './PopupForm';
import { pmApi, type SystemSpecification, type SystemSpecificationConversion } from '../../../lib/pmApi';

type Priority = 'auto' | 'urgent' | 'high' | 'medium' | 'low';
type TaskPriority = 'Critical' | 'High' | 'Medium' | 'Low';
type MilestoneDraft = {
  title: string;
  description: string;
  success_measure: string;
  priority: TaskPriority;
  dependencies: string;
  notes: string;
  subtasks: string[];
};
type Draft = {
  goal: { title: string; description: string; goal_type: string; priority: Priority; source_notes: string };
  plan: { title: string; objective: string; background: string; proposed_approach: string; expected_outcomes: string; risks: string; resource_requirements: string; priority: Priority };
  milestones: MilestoneDraft[];
  open_questions: string[];
};

const input = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500';
const button = 'rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50';
const priorities: Priority[] = ['auto', 'urgent', 'high', 'medium', 'low'];
const taskPriorities: TaskPriority[] = ['Critical', 'High', 'Medium', 'Low'];
const goalTypes = ['business_goal', 'event', 'launch', 'marketing', 'deadline', 'decision', 'opportunity', 'other'];
const asText = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const asList = (value: unknown) => Array.isArray(value) ? value.map(asText).filter(Boolean) : [];

function buildDraft(specification: SystemSpecification): Draft {
  const pages = (specification.structure ?? []).filter((item) =>
    Boolean(asText(item.title) || asText(item.description) || asText(item.requirements))
  );
  const references = (specification.references ?? []).filter((ref) => asText(ref.url)).map((ref) =>
    [asText(ref.title) || asText(ref.url), asText(ref.url), asText(ref.notes)].filter(Boolean).join(' — ')
  );
  const ideas = asList(specification.ideas);
  const sourceNotes = [
    'Source: System Planning #' + specification.id + ' — ' + specification.name,
    references.length ? 'Reference links:\n' + references.map((ref) => '- ' + ref).join('\n') : '',
    ideas.length ? 'Additional ideas:\n' + ideas.map((idea) => '- ' + idea).join('\n') : '',
    asText(specification.discussion_notes) ? 'Discussion notes:\n' + asText(specification.discussion_notes) : '',
  ].filter(Boolean).join('\n\n');

  const milestones: MilestoneDraft[] = pages.map((page, index) => {
    const title = asText(page.title) || 'System design item ' + (index + 1);
    const description = asText(page.description);
    const requirements = asText(page.requirements);
    const brief = [
      'PURPOSE',
      'Implement the "' + title + '" part of ' + specification.name + ' using the source requirements below. Keep the implementation consistent with the existing application architecture and shared UI patterns.',
      description ? '\nDESIGN / FUNCTIONAL DESCRIPTION\n' + description : '',
      requirements ? '\nREQUIREMENTS\n' + requirements : '',
      '\nIMPLEMENTATION EXPECTATIONS',
      '- Review the existing codebase and identify the appropriate frontend, backend, data and permission layers before making changes.',
      '- Implement only the behaviour and fields described in this system design. Do not assume missing business rules; raise questions for clarification.',
      '- Reuse existing authentication, layout, components, API conventions and shared services where applicable rather than creating parallel systems.',
      '- Handle loading, empty, validation, success and error states relevant to the described behaviour.',
      '\nACCEPTANCE CRITERIA',
      '- The delivered screen or workflow matches the supplied description and requirements.',
      '- All explicitly listed actions, fields and rules work as described.',
      '- Invalid or incomplete input is handled clearly and does not corrupt saved data.',
      '- Changes are persisted and displayed consistently wherever the specified workflow requires it.',
      '- Relevant role/access restrictions are enforced where the source specification defines them.',
      '- The implementation is responsive and follows existing application design conventions.',
      '- Developer provides a concise test summary and evidence for the completed requirements.',
      '\nOUT OF SCOPE / CLARIFICATION',
      '- Any behaviour, role, integration, status, field or business rule not stated in the source must be confirmed before implementation; do not invent it.',
    ].filter(Boolean).join('\n');
    return {
      title: 'Implement ' + title,
      description: brief,
      success_measure: 'The "' + title + '" workflow is implemented and every requirement recorded in System Planning is demonstrated and verified.',
      priority: 'Medium',
      dependencies: '',
      notes: references.join('\n'),
      subtasks: [
        'Review the existing application structure and confirm the files, APIs and data models involved in "' + title + '".',
        'Implement the data and backend behaviour explicitly required for this item.',
        'Implement the user interface and connect it to the required backend behaviour.',
        'Add input validation, permission checks and loading/empty/error states required by the specification.',
        'Test each stated requirement and resolve defects.',
        'Provide QA evidence and a short implementation handover.',
      ],
    };
  });

  if (!milestones.length) {
    milestones.push({
      title: 'Review and detail the ' + specification.name + ' requirements',
      description: [
        'Review the saved System Planning record and turn its purpose, ideas, references and discussion notes into a confirmed, implementation-ready screen and workflow specification.',
        asText(specification.purpose) ? '\nCURRENT PURPOSE\n' + asText(specification.purpose) : '',
        ideas.length ? '\nIDEAS TO VALIDATE\n' + ideas.map((idea) => '- ' + idea).join('\n') : '',
        asText(specification.discussion_notes) ? '\nDISCUSSION NOTES\n' + asText(specification.discussion_notes) : '',
        '\nACCEPTANCE CRITERIA\n- Required pages, user roles, workflows, fields and business rules are documented.\n- Open questions are recorded and confirmed before development tasks are assigned.\n- The approved specification is updated in System Planning.',
      ].filter(Boolean).join('\n'),
      success_measure: 'The system design contains enough confirmed detail to create developer tasks without guessing.',
      priority: 'Medium',
      dependencies: '',
      notes: references.join('\n'),
      subtasks: ['Review the purpose and all supplied notes', 'Confirm user roles and key workflows', 'Document missing fields and business rules as questions', 'Update System Planning with the confirmed requirements'],
    });
  }

  return {
    goal: {
      title: 'Deliver ' + specification.name,
      description: asText(specification.purpose) || 'Deliver the system described in System Planning, using the approved screens, workflows and requirements as the scope of work.',
      goal_type: 'business_goal',
      priority: 'medium',
      source_notes: sourceNotes,
    },
    plan: {
      title: specification.name + ' — implementation plan',
      objective: asText(specification.purpose) || 'Implement the system design recorded in System Planning.',
      background: 'This plan is generated directly from System Planning record #' + specification.id + '. The original specification remains the source of truth. Business association: ' + (specification.business?.name || 'not assigned') + '.',
      proposed_approach: [
        '1. Review each milestone against the saved system design and confirm any open business rules before development.',
        '2. Inspect the existing application architecture and agree the implementation approach; reuse existing authentication, UI, APIs and data structures where appropriate.',
        '3. Deliver the milestones in the order shown, adjusting dependencies only when confirmed by the technical design.',
        '4. Test each requirement against its acceptance criteria and complete QA before marking the milestone ready.',
        '5. After the plan is reviewed and approved, use the existing Taskmandu task composer to assign the detailed milestone briefs to the appropriate team members.',
        'No Taskmandu tasks, owners, dates or project links are created by this conversion.',
      ].join('\n\n'),
      expected_outcomes: 'The system described in the source specification is delivered through reviewed milestones with detailed developer briefs, measurable acceptance criteria and QA evidence.',
      risks: 'Missing or ambiguous business rules may block implementation. Confirm unspecified workflows, permissions, statuses, integrations and data requirements before assigning affected milestones. Dependencies must be validated against the existing codebase.',
      resource_requirements: 'Development, technical review and QA capacity. Specific owners and estimates are to be selected during task assignment.',
      priority: 'medium',
    },
    milestones,
    open_questions: [],
  };
}

export default function SystemSpecificationConversionModal({ specification, onClose, onConverted }: {
  specification: SystemSpecification;
  onClose: () => void;
  onConverted: (result: { conversion: SystemSpecificationConversion; goal: { id: number; title: string }; plan: { id: number; title: string }; milestones_created: number }) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => buildDraft(specification));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const initial = useRef(JSON.stringify(buildDraft(specification)));

  const updateGoal = (patch: Partial<Draft['goal']>) => setDraft((current) => current ? { ...current, goal: { ...current.goal, ...patch } } : current);
  const updatePlan = (patch: Partial<Draft['plan']>) => setDraft((current) => current ? { ...current, plan: { ...current.plan, ...patch } } : current);
  const updateMilestone = (index: number, patch: Partial<MilestoneDraft>) => setDraft((current) => current ? {
    ...current,
    milestones: current.milestones.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item),
  } : current);

  async function save() {
    if (!draft || !draft.goal.title.trim() || !draft.plan.title.trim() || !draft.milestones.length) return;
    if (draft.milestones.some((item) => !item.title.trim() || !item.description.trim())) {
      setError('Every milestone needs a title and a developer brief before it can be saved.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const { data } = await pmApi.convertSystemSpecification(specification.id, draft);
      onConverted({ conversion: data.conversion, goal: data.goal, plan: data.plan, milestones_created: data.milestones_created });
    } catch (e: any) {
      setError(e?.response?.data?.message || e?.response?.data?.error || e?.message || 'Unable to save this conversion.');
    } finally {
      setSaving(false);
    }
  }

  const dirty = JSON.stringify(draft) !== initial.current;
  return <PopupForm title={'Convert ' + specification.name + ' to Goals & Plans'} dirty={dirty} saving={saving} saveLabel="Create goal, plan and milestones" error={error} onSave={() => void save()} onClose={onClose}
    extra={<span className="text-xs text-emerald-700">Built from saved system design · No AI</span>}
    <>
      <p className="mb-3 text-xs text-slate-500">Review and edit the proposal before saving. Nothing is created in Goals & Plans until you press Create. No Taskmandu tickets are sent at this stage.</p>
      <section className="space-y-3 rounded-xl border border-slate-200 p-3">
        <h4 className="font-semibold text-slate-900">Goal</h4>
        <label className="block text-xs font-medium text-slate-600">Goal title<input className={input + ' mt-1'} value={draft.goal.title} onChange={(e) => updateGoal({ title: e.target.value })}/></label>
        <label className="block text-xs font-medium text-slate-600">Outcome / description<textarea className={input + ' mt-1'} rows={3} value={draft.goal.description} onChange={(e) => updateGoal({ description: e.target.value })}/></label>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block text-xs font-medium text-slate-600">Goal type<select className={input + ' mt-1'} value={draft.goal.goal_type} onChange={(e) => updateGoal({ goal_type: e.target.value })}>{goalTypes.map((type) => <option key={type} value={type}>{type.replace('_', ' ')}</option>)}</select></label>
          <label className="block text-xs font-medium text-slate-600">Priority<select className={input + ' mt-1'} value={draft.goal.priority} onChange={(e) => updateGoal({ priority: e.target.value as Priority })}>{priorities.map((priority) => <option key={priority} value={priority}>{priority}</option>)}</select></label>
        </div>
      </section>
      <section className="mt-4 space-y-3 rounded-xl border border-slate-200 p-3">
        <h4 className="font-semibold text-slate-900">Implementation plan</h4>
        <label className="block text-xs font-medium text-slate-600">Plan title<input className={input + ' mt-1'} value={draft.plan.title} onChange={(e) => updatePlan({ title: e.target.value })}/></label>
        <label className="block text-xs font-medium text-slate-600">Objective<textarea className={input + ' mt-1'} rows={2} value={draft.plan.objective} onChange={(e) => updatePlan({ objective: e.target.value })}/></label>
        <label className="block text-xs font-medium text-slate-600">Background<textarea className={input + ' mt-1'} rows={2} value={draft.plan.background} onChange={(e) => updatePlan({ background: e.target.value })}/></label>
        <label className="block text-xs font-medium text-slate-600">Proposed approach<textarea className={input + ' mt-1'} rows={3} value={draft.plan.proposed_approach} onChange={(e) => updatePlan({ proposed_approach: e.target.value })}/></label>
        <label className="block text-xs font-medium text-slate-600">Expected outcomes<textarea className={input + ' mt-1'} rows={2} value={draft.plan.expected_outcomes} onChange={(e) => updatePlan({ expected_outcomes: e.target.value })}/></label>
        <label className="block text-xs font-medium text-slate-600">Risks / dependencies<textarea className={input + ' mt-1'} rows={2} value={draft.plan.risks} onChange={(e) => updatePlan({ risks: e.target.value })}/></label>
        <label className="block text-xs font-medium text-slate-600">Resources<textarea className={input + ' mt-1'} rows={2} value={draft.plan.resource_requirements} onChange={(e) => updatePlan({ resource_requirements: e.target.value })}/></label>
      </section>
      <section className="mt-4 space-y-3">
        <div><h4 className="font-semibold text-slate-900">Milestones / assignable task briefs ({draft.milestones.length})</h4><p className="text-xs text-slate-500">Each becomes a roadmap task. After plan approval, the existing Taskmandu composer uses its detailed description, success measure, dependencies and subtasks.</p></div>
        <button type="button" className={button} onClick={() => setDraft((current) => current ? { ...current, milestones: [...current.milestones, { title: '', description: '', success_measure: '', priority: 'Medium', dependencies: '', notes: '', subtasks: [] }] } : current)}>+ Add task</button>
        {draft.milestones.map((milestone, index) => <article key={index} className="space-y-2 rounded-xl border border-slate-200 p-3">
          <div className="flex items-center justify-between gap-2"><h5 className="text-sm font-semibold">Task {index + 1}</h5><button type="button" className="text-xs text-rose-600" onClick={() => setDraft((current) => current ? { ...current, milestones: current.milestones.filter((_, i) => i !== index) } : current)}>Remove</button></div>
          <label className="block text-xs font-medium text-slate-600">Task title<input className={input + ' mt-1'} value={milestone.title} onChange={(e) => updateMilestone(index, { title: e.target.value })}/></label>
          <label className="block text-xs font-medium text-slate-600">Developer brief and acceptance criteria<textarea className={input + ' mt-1'} rows={7} value={milestone.description} onChange={(e) => updateMilestone(index, { description: e.target.value })}/></label>
          <label className="block text-xs font-medium text-slate-600">Success measure<textarea className={input + ' mt-1'} rows={2} value={milestone.success_measure} onChange={(e) => updateMilestone(index, { success_measure: e.target.value })}/></label>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-xs font-medium text-slate-600">Priority<select className={input + ' mt-1'} value={milestone.priority} onChange={(e) => updateMilestone(index, { priority: e.target.value as TaskPriority })}>{taskPriorities.map((priority) => <option key={priority} value={priority}>{priority}</option>)}</select></label>
            <label className="block text-xs font-medium text-slate-600">Dependencies<input className={input + ' mt-1'} value={milestone.dependencies} onChange={(e) => updateMilestone(index, { dependencies: e.target.value })}/></label>
          </div>
          <label className="block text-xs font-medium text-slate-600">Implementation steps / subtasks (one per line)<textarea className={input + ' mt-1'} rows={4} value={milestone.subtasks.join('\n')} onChange={(e) => updateMilestone(index, { subtasks: e.target.value.split('\n').map((line) => line.trim()).filter(Boolean) })}/></label>
          <label className="block text-xs font-medium text-slate-600">Notes / references<textarea className={input + ' mt-1'} rows={2} value={milestone.notes} onChange={(e) => updateMilestone(index, { notes: e.target.value })}/></label>
        </article>)}
      </section>
      {draft.open_questions.length > 0 && <section className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3"><h4 className="font-semibold text-amber-900">Questions to resolve</h4><ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-amber-900">{draft.open_questions.map((question, index) => <li key={index}>{question}</li>)}</ul></section>}
    </>}
  </PopupForm>;
}
