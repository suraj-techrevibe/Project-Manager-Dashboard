import { CHECKIN_NAME, type PmPage } from '@/lib/pmNav';

export interface PageGuideContent {
  /** One sentence: what this page is for. */
  purpose: string;
  /** When to open it. */
  when: string;
  /** Numbered steps for using it. */
  steps: string[];
  /** What to look at; the signals that matter. */
  lookFor: string[];
  /** Where to go next, or what this page is NOT for. */
  next: string;
}

export const PAGE_GUIDES: Partial<Record<PmPage, PageGuideContent>> = {
  today: {
    purpose: 'Your morning overview. It shows what needs a decision and how the team and delivery are doing, without letting you edit anything.',
    when: 'First thing each day, and again before the team meeting.',
    steps: [
      'Read "Needs you today" and work from the top. Red rows are urgent. Each row opens the page where you act.',
      'Scan Today and Needs attention for overdue, blocked and stale tasks.',
      'Glance at Team capacity. Open Team workload if someone is overloaded.',
      'Use the Sync button if the numbers look old.',
    ],
    lookFor: ['Overdue and blocked counts going up', 'Anyone shown as overloaded', 'Requests or approvals waiting on you'],
    next: 'This page is a summary. Do the real work on the page each row links to.',
  },
  team: {
    purpose: 'See who is loaded, what kind of work they are doing, and which project each developer is investigating.',
    when: 'Before assigning new work, in weekly planning, and when someone says they are overloaded.',
    steps: [
      'Capacity: check the four tiles, then the table. Heaviest person is first. Click a person for details.',
      'Click "Tasks with no estimate" to see which tasks hide real load, then ask for estimates in Taskmandu.',
      'Type of work: pick a business or category to see Development, Research, QA and Maintenance hours.',
      'Investigations: assign a project to a developer to review, and track findings and review.',
    ],
    lookFor: ['Red or "Over capacity" people', 'People with spare hours', 'Overdue or blocked counts next to a name', 'QA hours bigger than Development'],
    next: 'To actually plan next week, go to Plan manager. Hours here are Taskmandu estimates, not timesheets.',
  },
  'plan-manager': {
    purpose: 'Your planning desk: keep each project\'s task list, plan the week, handle new requests, and see cost and profit.',
    when: 'Planning the week, when a request comes in, quoting new work, or checking profit for the month.',
    steps: [
      'Staff rates: enter each person\'s monthly cost, paid hours and utilization once. This sets how many hours each person can take.',
      'Projects: for each project, add its tasks (owner, due date, hours by phase). New tasks start in the backlog.',
      'Week: pick a week, pull project tasks into it, and check the team load on the right. Approve it to lock the baseline, close it when the week ends.',
      'Requests: when someone asks for work, write its tasks and hours there, pick people who have free time, approve, then create the tasks in Taskmandu.',
      'Weekly backlog: every task not in an open plan, across all projects, ready to add to a plan.',
      'Utilization, Profit and Hours guide show load, money and better hour estimates. Press the ? on each tab for its own steps.',
    ],
    lookFor: ['People over their target hours', 'Requests that no one has room for', 'Tasks with no hours or due date', 'Projects over budget'],
    next: 'Everything saves on the server. Nothing reaches Taskmandu until you press Send on a task or create tasks from an approved request. Outside people you type in stay here only.',
  },
  projects: {
    purpose: 'Every Taskmandu project with progress and risk. Open one to see its tasks, members and documents.',
    when: 'To check a business, find a project fast, or review what a project contains.',
    steps: [
      'Use the tiles to jump to projects with overdue or blocked tasks.',
      'Search, or filter by status. Sort by risk or progress.',
      'Click a project to see its tasks, members, documents and secrets.',
    ],
    lookFor: ['Projects with overdue or blocked tasks', 'Low progress with a near deadline', 'Projects with no manager'],
    next: 'For cross-project task lists use the All tasks tab at the top of this page.',
  },
  operations: {
    purpose: 'Your own management layer: goals, deadlines, plans, requests and ideas. Taskmandu stays the place for tasks.',
    when: 'When the boss gives direction, a client asks for something, or you need to track a goal.',
    steps: [
      'Overview: check awaiting-approval, changes requested and urgent tiles.',
      'Goals & Plans: under each business, record goals with a priority and deadline.',
      'Open a goal to add a plan, submit it for approval, then act on the decision.',
      'Records: look up past decisions and outcomes.',
    ],
    lookFor: ['Plans awaiting approval', 'Goals with no date', 'Requests past their due date'],
    next: 'Approved work becomes tasks through Brief to tickets or the Weekly plan.',
  },
  minutes: {
    purpose: 'Record meetings, decisions and action items, then follow them up.',
    when: 'Before a meeting to review open actions, and right after it to record outcomes.',
    steps: [
      'Before: open the Open actions tab and note what is overdue.',
      'During: press "+ New meeting" and record attendees, decisions and actions with owners and dates.',
      'After: finalise the minutes so they are shared and actions are tracked.',
      'Use "Build from Taskmandu activity" to draft minutes from what actually changed.',
    ],
    lookFor: ['Draft minutes not finalised', 'Overdue actions', 'Decisions with no owner'],
    next: 'Actions that need a ticket go to Brief to tickets.',
  },
  checkin: {
    purpose: `${CHECKIN_NAME} is a read-only briefing for before a meeting: what is risky, in progress and waiting, for each person and each project.`,
    when: 'Just before you talk to a team member or about a project, so you never need to open other tabs.',
    steps: [
      'Pick By team or By project, then a person or project. They are ordered riskiest first.',
      'Read the header (level and reasons) and the snapshot, then work down "Riskiest first".',
      'Tick Discussed as you go. Add what was agreed in the note. Tick Fixed when it is sorted.',
      'Press "Make talking agenda" for a copyable numbered list of what you have not yet discussed.',
    ],
    lookFor: ['People over weekly capacity', 'Overdue or blocked work', 'Items waiting on someone for 4+ days', 'The "could not be linked" line: those names need fixing'],
    next: 'This page only reads. Fix things in Projects, Plan manager or My Action List. Ticks never change Taskmandu; on action-list items, Discussed logs a follow-up and Fixed marks the item Done.',
  },
  brief: {
    purpose: 'Turn a brief, email or idea into well-formed Taskmandu tickets.',
    when: 'When new work has been agreed and needs tickets.',
    steps: ['Choose or paste the source.', 'Review and edit the generated tickets.', 'Push to Taskmandu when they look right. The push bar stays at the bottom of the screen.'],
    lookFor: ['Tickets with no assignee or project', 'Duplicate titles', 'Vague descriptions with no acceptance criteria'],
    next: 'For a whole week of work at once, use Plan manager instead.',
  },
  qa: {
    purpose: 'Verify finished work and retest fixes before it reaches the client.',
    when: 'Daily for priority businesses, and after developers mark fixes done.',
    steps: [
      'Use the stage tabs: Queue, Testing, Failed, Passed.',
      'Filter by business, site and assignee.',
      'Open an item to record the result and notes. Failed items go back to the developer.',
      'Add a QA item for something not in Taskmandu, or set up a project or site first.',
    ],
    lookFor: ['Failed items', 'Items ready to retest', 'Priority business sites with nothing tested lately'],
    next: 'Use QA reports to send a developer a handover report.',
  },
  'qa-reports': {
    purpose: 'Build a developer-ready report from recorded QA findings.',
    when: 'When you need to hand a developer a list of issues to fix.',
    steps: ['Choose the business, site and date range.', 'Check the included items.', 'Generate the report, then save or print it.'],
    lookFor: ['Items missing steps to reproduce or screenshots', 'The right date range'],
    next: 'Record the findings first in QA Center.',
  },
  scope: {
    purpose: 'Check whether a request is inside what was agreed, or a change request.',
    when: 'When a client or the boss asks for something that may be extra.',
    steps: ['Paste the agreed scope and the new request.', 'Read the verdict and reasons.', 'If it is out of scope, draft the change request.'],
    lookFor: ['Verdict: in scope, partly, or out', 'The clauses it was matched against'],
    next: 'Out-of-scope work goes to Operations for a decision.',
  },
  git: {
    purpose: 'See repository activity and delivery signals alongside tasks.',
    when: 'To check whether work is really moving in code, not just in Taskmandu.',
    steps: ['Pick a repository.', 'Review recent commits and pull requests.', 'Compare against task status.'],
    lookFor: ['Tasks marked done with no commits', 'Long-open pull requests', 'Quiet repositories'],
    next: 'Differences between code and task status are something to ask the developer about.',
  },
  reports: {
    purpose: 'Reports for the boss and for yourself: a live overview, date-range reports and saved daily or weekly updates.',
    when: 'At the end of the day or week, or before a management meeting.',
    steps: [
      'Management overview: current snapshot of the board.',
      'Date-range reports: pick a period, then switch between QA, meetings and performance.',
      'Daily & weekly reports: generate an update, edit it, and save it.',
    ],
    lookFor: ['Completion versus overdue trend', 'QA fail rate', 'Meeting actions closed'],
    next: 'Reports read data; fix problems in the page they come from.',
  },
  'action-list': {
    purpose: 'Your personal notebook. Write anything down at once, sort it later, and let the Needs attention strip stop you forgetting things.',
    when: 'Whenever something comes to mind, and for a 5-minute review at the start of each day.',
    steps: [
      'Write: type anything in the "Write anything down" box and press Save to Inbox. No category, date or priority needed.',
      'Find it below: every saved note is a card in the list. The blue Organise button is at the bottom-left of the card.',
      'Organise: opens a form for Type, Business, Project, Priority, Due date, Follow up date and Waiting for. Fill only what you know.',
      'Filters use those fields. A due date puts it in Today, Overdue or Upcoming. Waiting for puts it in Waiting. A note with no fields stays in Inbox and No date, and search still finds it.',
      'Star (☆) anything you must not forget. Starred items always rise to the top.',
      'Send to… opens the create form for that place, filled from your note: Operations request, idea or goal, QA item, Meeting minutes, Brief to tickets or Weekly plan. Check it, then press its Create / Save / Push button. Nothing is saved before that, and the note is tagged as sent only after. "Taskmandu task" shows a small form (project, assignee, due date) under the note.',
      'To work in your own order: More filters → Sort: my order, then drag the ⠿ handle. Work from number 1 downwards.',
      'After chasing someone, press Followed up and set the next follow-up date. This never closes the item.',
      'Mark an item Done yourself when it is resolved. Nothing completes automatically.',
    ],
    lookFor: ['Starred and overdue items', 'Follow-ups due today', 'Waiting items with no follow-up date', 'Inbox notes older than 2 days', 'The Daily review button: six morning questions with counts'],
    next: 'Real team tasks belong in Taskmandu. This list is for what you need to remember, chase and prepare.',
  },
  dictionary: {
    purpose: 'The keyword rules that sort tasks into Development, Research, QA and Maintenance. Used by Team workload.',
    when: 'When "Needs review" shows tasks it could not sort, or when categories look wrong.',
    steps: ['Open "Needs review" first and set a category for each task.', 'Use the test box to see how a task title would be sorted.', 'Add or edit keywords so new tasks sort themselves.'],
    lookFor: ['Number of unclassified tasks', 'Keywords that clash between categories'],
    next: 'This does not change Taskmandu. It only changes how this dashboard groups hours.',
  },
  tasks: {
    purpose: 'Every task and completed sub-task across all projects, with filters.',
    when: 'To find a task, check an owner\'s list, or review recently completed work.',
    steps: ['Filter by project, person, status or due date.', 'Open a task in Taskmandu from its link.', 'Use the sub-task view to see what was finished.'],
    lookFor: ['Tasks with no owner', 'Overdue and blocked', 'Stale tasks with no recent activity'],
    next: 'Create or edit tasks in Taskmandu. This view only reads.',
  },
};


/** Short guides for each Plan Manager sub-tab. The ? button beside the tabs shows the one for the open tab. */
export const PLAN_MANAGER_TAB_GUIDES: Record<string, { title: string } & PageGuideContent> = {
  paste: {
    title: 'Paste plan',
    purpose: 'Fill project details, tasks, hours and a weekly plan by pasting one note, instead of typing each box.',
    when: 'When you already have the plan written down.',
    steps: [
      'Press Copy blank template and fill it in wherever you write your notes.',
      'Paste the full note and press Parse and fill the fields.',
      'Check the business, owners and due dates. Red boxes need your attention.',
      'Press Create. Nothing is sent to Taskmandu until you press Send on the tasks.',
    ],
    lookFor: ['Owners that did not match a person', 'Missing due dates or hours', 'Tasks already in the project (unticked for you)'],
    next: 'Open the weekly plan or project to review, then send tasks to Taskmandu.',
  },
  plans: {
    title: 'Week',
    purpose: 'A plan is your commitment for one week (or period): which tasks, how many hours each.',
    when: 'At the start of each week, and when you close the week.',
    steps: [
      'Press + New plan. It opens with next week\'s dates.',
      'Press + Add task to create a new one, or tick existing tasks, and set "This week" hours for each.',
      'Press Approve plan. This locks the baseline, so later changes are tracked against it.',
      'When the week ends, press Close & review carry-over. Unfinished in-progress tasks can roll into a new plan.',
    ],
    lookFor: ['Warnings under a plan (someone over target hours)', 'Tasks without hours', 'Carry-over count on closed plans'],
    next: 'Open "+ Add / edit tasks" on a plan to add or change its tasks.',
  },
  edit: {
    title: 'Edit plan',
    purpose: 'Choose the tasks and hours for this plan.',
    when: 'While building a plan, or adjusting an approved one.',
    steps: [
      'Check the name and dates. Dates can only change while the plan is a draft.',
      'Under "Tasks in this plan", tick each task you commit to and type its hours for this week.',
      'The "Approved requests" card (if shown) lists work already reserved from Requests. Do not add it again here.',
      'Open "Leave, holidays and non-task hours" only if someone is away or has meetings and QA this week.',
    ],
    lookFor: ['Warnings about people over their hours', 'Tasks you ticked but gave 0 hours'],
    next: 'Go back to the Week tab and press Approve week.',
  },
  projects: {
    title: 'Projects and tasks',
    purpose: 'The full task list of each project, with owner, due date and hours by phase. This is where tasks are created.',
    when: 'When you plan a project, add a task, or send tasks to Taskmandu.',
    steps: [
      'Open a project (or press Edit project).',
      'Press + Add task. A popup opens with the standard task form: title, description, owner, priority, due date, phase hours.',
      'Press Add task to keep it. Press Discard to throw it away.',
      'Press Send to Taskmandu on a task (or Send all) when it is ready. Nothing is created there before that.',
      'Open the Proposal to print or save a quote for your boss.',
    ],
    lookFor: ['Tasks with no owner or hours', 'Cost showing NPR 0 (set the person\'s monthly cost in Staff rates)'],
    next: 'To commit tasks to a week, tick them in a Weekly plan.',
  },
  pedit: {
    title: 'Edit project',
    purpose: 'Set the project\'s type, income month, budget notes and manage all its tasks.',
    when: 'When setting up a project or fixing its tasks.',
    steps: [
      'Choose Internal business or Client work, and link a Taskmandu project for client work.',
      'Fill the proposal summary and terms if you will print a proposal.',
      'Add tasks with + Add task, or bring in Existing Taskmandu tasks.',
      'Send tasks to Taskmandu once the project is linked.',
    ],
    lookFor: ['Cost against budget bar', 'The warning about missing cost rates'],
    next: 'Open the Proposal or add the tasks to a Weekly plan.',
  },
  requests: {
    title: 'Requests',
    purpose: 'Handle a new piece of work: plan its tasks and hours, see who has time, approve, and create the tasks.',
    when: 'When your boss, a client, your team or you ask for new work.',
    steps: [
      'Press New request. Give it a title, project, priority and wanted-by date.',
      'Under Tasks, write each task with its description, hours and week. Only people with enough free time are offered as owner. You can type a name that is not in the list; it is not added to Taskmandu.',
      'If nobody has room, press Try next week or Make room to move or push someone else\'s task. Nothing changes until you approve.',
      'Check total hours, cost and suggested price, then press Approve and reserve the hours.',
      'After approval, press Create tasks in Taskmandu. The standard form opens filled in; check it and create.',
    ],
    lookFor: ['Amber rows (nobody free)', 'The red box asking to confirm changes to real Taskmandu tasks', 'The cost and suggested price boxes'],
    next: 'Approved requests also show inside the Weekly plan for their dates.',
  },
  backlog: {
    title: 'Weekly backlog',
    purpose: 'Every task that is not in an open plan, across all projects, ready to pick for a week.',
    when: 'When choosing what to do next, or tidying tasks the boss dropped.',
    steps: [
      'Find the task under its project.',
      'Use "Add to plan…" to put it into a plan.',
      'Edit the task right there with the standard form, or press Cancel task if it is dropped.',
      'Press + Add task on a project to add a new one with the standard popup.',
    ],
    lookFor: ['Tasks with no owner', 'Old tasks that should be cancelled'],
    next: 'Open the Week tab to approve the plan you added tasks to.',
  },
  staff: {
    title: 'Staff rates',
    purpose: 'How much each person costs and how many hours they can really take.',
    when: 'Once at the start, and when pay or hours change.',
    steps: [
      'Set monthly cost, weekly paid hours and utilization % for each person.',
      'Add an outside person for someone not in Taskmandu. They stay in this tool only.',
      'Plan settings: set the quote margin % and the Standard phase add-ons (% of Build hours for planning, requirements, test, QA, rework).',
    ],
    lookFor: ['People with no monthly cost (their tasks show NPR 0)'],
    next: 'Capacity everywhere (requests, plans, team) uses these numbers.',
  },
  util: {
    title: 'Utilization',
    purpose: 'How full each person is for a plan\'s dates against their target hours.',
    when: 'Before approving a plan, or when someone says they are overloaded.',
    steps: ['Pick the plan or dates at the top.', 'Read each bar: grey is other Taskmandu work, indigo is this plan, amber is meetings and QA.', 'Move tasks to someone with room if a bar is over.'],
    lookFor: ['Red or amber over-target bars', 'Tasks counted with an assumed estimate'],
    next: 'Fix tasks in Edit plan or reassign in Projects.',
  },
  profit: {
    title: 'Profit',
    purpose: 'Monthly profit and what each kind of service earns.',
    when: 'At month end or when pricing new work.',
    steps: ['Pick the month.', 'On each project (Edit project) enter revenue, expenses, income month and days to finish.', 'Read profit per project and per service, and add monthly overheads.'],
    lookFor: ['Projects marked "quoted" (no revenue entered yet)', 'Services that earn less than they cost'],
    next: 'Use the results to set quotes in Requests.',
  },
  guide: {
    title: 'Hours guide',
    purpose: 'Stop guessing hours: standard sizes, what real tasks took, and cost efficiency.',
    when: 'When estimating a task or reviewing how accurate estimates were.',
    steps: ['Size guide: set the hours for each size. On a task, the Size box fills the Build hours from it, then Standard phases adds the rest.', 'Learn from real hours: compare planned hours with actual hours to correct your sizes.', 'Cost efficiency: see each person\'s effective cost per hour, cheapest first.'],
    lookFor: ['Sizes where actual is far above plan'],
    next: 'Use the Size box when adding tasks.',
  },
};
