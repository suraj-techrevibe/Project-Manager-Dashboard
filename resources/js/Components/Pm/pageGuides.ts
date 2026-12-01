import type { PmPage } from '@/lib/pmNav';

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
    next: 'To actually plan next week, go to Weekly assignment plan. Hours here are Taskmandu estimates, not timesheets.',
  },
  'weekly-plan': {
    purpose: 'Plan the week\'s tasks, get approval, then create them in Taskmandu in one go.',
    when: 'Weekly, before the week starts (Sunday evening, Nepal Sunday morning).',
    steps: [
      'Pick the week, or press "+ New week". Use "Carry over unfinished" to pull last week\'s open work.',
      'Add one assignment per task: title, what done looks like, assignee, project, hours, due date.',
      'Check "Who has room" on the right so nobody goes red.',
      'Budgets: open "Project budgets and cost rates", set each person\'s monthly cost once, then add one budget per business. Print the estimate, send it, and press "Mark approved". "Budget by business" shows approved, used and remaining as you plan.',
      'Save the draft, then submit for approval. Approve and release creates the tasks in Taskmandu.',
    ],
    lookFor: ['Anyone over 36h', 'Assignments with no hours or no due date', 'Status chips after release: Created, Queued, Failed'],
    next: 'Nothing is created in Taskmandu until approval. If a release fails, use "Retry failed tickets".',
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
      'Goals & Dates: record goals with an owner, priority and deadline.',
      'Plans: draft a plan, submit it for approval, then act on the decision.',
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
  brief: {
    purpose: 'Turn a brief, email or idea into well-formed Taskmandu tickets.',
    when: 'When new work has been agreed and needs tickets.',
    steps: ['Choose or paste the source.', 'Review and edit the generated tickets.', 'Push to Taskmandu when they look right. The push bar stays at the bottom of the screen.'],
    lookFor: ['Tickets with no assignee or project', 'Duplicate titles', 'Vague descriptions with no acceptance criteria'],
    next: 'For a whole week of work at once, use the Weekly assignment plan instead.',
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
